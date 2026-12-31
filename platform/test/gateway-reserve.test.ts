import { describe, expect, it } from 'vitest';
import { allowance, decide, refusal, type Limits, type Spend } from '../src/gateway/caps.ts';
import { costUsd } from '../src/gateway/pricing.ts';
import { errorRow, shutdownRow } from '../src/gateway/request.ts';
import { BYTES_PER_TOKEN, IMAGE_TOKENS, MAX_PROMPT_TOKENS, estimatePromptTokens, openCall, OVERHEAD_TOKENS, UNSIZED_TOKENS, holdUsd, type ReserveDb, type ReserveRow } from '../src/gateway/reserve.ts';
import type { GatewayRequest } from '../src/gateway/validate.ts';

const HAIKU = 'claude-haiku-5-5';
const req = (over: Partial<GatewayRequest> = {}): GatewayRequest => ({ app: 'a', model: HAIKU, max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }], ...over });
const user = (...content: unknown[]) => ({ messages: [{ role: 'user', content }] });
const tokens = (over: Partial<GatewayRequest>) => estimatePromptTokens(req(over));
const size = (v: unknown) => Math.ceil(new TextEncoder().encode(JSON.stringify(v)).length / 3);

describe('estimatePromptTokens', () => {
  const empty = tokens(user());
  it('counts text by its UTF-8 bytes, three a token, in messages, system and tools', () => {
    expect(BYTES_PER_TOKEN).toBe(3);
    expect(tokens({ messages: [{ role: 'user', content: '' }] })).toBe(OVERHEAD_TOKENS + size('') + size({ role: 'user', content: null }) + size(''));
    const more = (over: Partial<GatewayRequest>, base: Partial<GatewayRequest>) => tokens(over) - tokens(base);
    expect(more({ messages: [{ role: 'user', content: 'é'.repeat(75) }] }, { messages: [{ role: 'user', content: '' }] })).toBe(50);
    expect(more(user({ type: 'text', text: 'x'.repeat(150) }), user({ type: 'text', text: '' }))).toBe(50);
    expect(more({ system: 'x'.repeat(150) }, { system: '' })).toBe(50);
    expect(more({ system: [{ type: 'text', text: 'x'.repeat(150) }] }, { system: [{ type: 'text', text: '' }] })).toBe(50);
    expect(more({ tools: [{ name: 'x'.repeat(150) }] }, { tools: [{ name: '' }] })).toBe(50);
    expect(more({ messages: [...req().messages, ...req().messages] }, {})).toBe(size({ role: 'user', content: null }) + size('hi'));
  });
  it('counts an image as the most one can take, whatever its bytes, also inside a tool result', () => {
    const image = (data: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data } });
    expect(tokens(user(image('x'.repeat(90_000))))).toBe(tokens(user(image('x'))));
    expect(tokens(user(image('x'))) - empty).toBe(size({ ...image(''), source: null }) + IMAGE_TOKENS);
    const result = (data: string) => user({ type: 'tool_result', tool_use_id: 't', content: [image(data), image(data)] });
    expect(tokens(result('x'.repeat(90_000)))).toBe(tokens(result('x')));
    expect(tokens(result('x')) - empty).toBeGreaterThan(2 * IMAGE_TOKENS);
    expect(tokens(user({ type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(1500) })) - empty).toBeGreaterThan(500);
  });
  it('does not take an image shape for an image where the API reads text', () => {
    const input = { type: 'image', source: { data: 'x'.repeat(90_000) } };
    expect(tokens(user({ type: 'tool_use', id: 't', name: 'n', input }))).toBeGreaterThan(30_000);
  });
  it('assumes a size for what the body does not show: a PDF, a URL, a file id, a server-side tool', () => {
    const doc = (source: unknown) => tokens(user({ type: 'document', source })) - empty;
    expect(doc({ type: 'url', url: 'https://example.org/a.pdf' })).toBe(UNSIZED_TOKENS);
    expect(doc({ type: 'file', file_id: 'f' })).toBe(UNSIZED_TOKENS);
    expect(doc({ type: 'base64', data: 'x' })).toBe(UNSIZED_TOKENS);
    expect(doc(undefined)).toBe(UNSIZED_TOKENS);
    expect(doc({ type: 'base64', data: 'x'.repeat(600_000) })).toBeGreaterThan(200_000);
    expect(doc({ type: 'text', data: 'x' })).toBeLessThan(200);
    const tool = (t: Record<string, unknown>) => tokens({ tools: [t] }) - tokens({}) - size(t);
    expect(tool({ type: 'web_search_20260318', name: 'web_search' })).toBe(UNSIZED_TOKENS);
    expect(tool({ type: 'custom', name: 'mine' })).toBe(0);
    expect(tool({ name: 'mine' })).toBe(0);
  });
  it('stops at the context window, and does not throw on odd blocks', () => {
    expect(tokens(user('x'.repeat(3_000_000)))).toBe(MAX_PROMPT_TOKENS);
    expect(tokens({ messages: [null, 3], tools: [null] })).toBeGreaterThan(OVERHEAD_TOKENS);
    expect(tokens(user({ type: 'tool_result' }, null))).toBeGreaterThan(empty);
  });
});

describe('holdUsd', () => {
  const at = (model: string, r: GatewayRequest) => costUsd(model, { cache_creation_input_tokens: estimatePromptTokens(r), output_tokens: r.max_tokens });
  it('is the whole prompt at the cache-write price and max_tokens of output', () => {
    expect(holdUsd(req())).toBe(at(HAIKU, req()));
    expect(holdUsd(req({ max_tokens: 2000 })) - holdUsd(req())).toBeCloseTo(0.0005, 9);
    // past 100K tokens the long-prompt prices apply
    const long = req(user('x'.repeat(300_000)));
    expect(holdUsd(long)).toBeGreaterThan(0.06);
  });
  it('is at least what the ledger records for the estimated prompt, at the requested model\'s own price', () => {
    for (const model of [HAIKU, 'claude-sonnet-5-5', 'claude-opus-5-5']) {
      const r = req({ model });
      for (const field of ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']) expect(holdUsd(r)).toBeGreaterThanOrEqual(costUsd(model, { [field]: estimatePromptTokens(r), output_tokens: 1000 }));
      expect(holdUsd(r)).toBe(at(model, r));
    }
  });
  it('holds a model the table does not know at the default model\'s prices', () => {
    const r = req({ model: 'new-model' });
    expect(holdUsd(r)).toBe(at('claude-opus-5-5', r));
  });
});

const limits: Limits = { cap_day_usd: 2, cap_week_usd: 10, cap_month_usd: 20, cap_user_day_usd: 0.3, cap_app_user_day_calls: 3 };
const quiet: Spend = { app_day: 0, app_week: 0, app_month: 0, user_day: 0, app_user_day_calls: 0 };
const now = new Date('2026-11-11T15:30:00Z');
const UNTIL = '2026-11-11T15:38:00+00:00';
const SOON = '2026-11-11T15:38:00.000Z';
const TOMORROW = '2026-11-12T00:00:00.000Z';

describe('refusals while calls are in flight', () => {
  it('reset when the reservations expire if they alone fill the cap, else with the window', () => {
    for (const [scope, spent, held] of [
      ['app-day', { app_day: 2 }, { held_app: '0.5' }],
      ['app-week', { app_week: 10 }, { held_app: 0.5 }],
      ['app-month', { app_month: 20 }, { held_app: 0.5 }],
      ['user-day', { user_day: 0.3 }, { held_user: 0.1 }],
      ['app-user-day-calls', { app_user_day_calls: 3 }, { held_app_user_calls: 1 }],
    ] as const) expect(decide({ ...quiet, ...spent, ...held, held_until: UNTIL }, limits, now)).toMatchObject({ scope, in_flight: true, resets_at: SOON });
    const own: Limits = { ...limits, cap_app_user_day_usd: 0.1, cap_app_user_week_usd: 0.2, cap_app_user_week_calls: 4 };
    for (const [scope, spent, held] of [
      ['app-user-day', { app_user_day: 0.1 }, { held_app_user: 0.05 }],
      ['app-user-week', { app_user_week: 0.2 }, { held_app_user: 0.05 }],
      ['app-user-week-calls', { app_user_week_calls: 4 }, { held_app_user_calls: 1 }],
    ] as const) expect(decide({ ...quiet, ...spent, ...held, held_until: UNTIL }, own, now)).toMatchObject({ scope, in_flight: true, resets_at: SOON });
    // Another scope's reservations do not explain this one, and a full cap stays full.
    expect(decide({ ...quiet, user_day: 0.3, held_app: 1, held_until: UNTIL }, limits, now)).toMatchObject({ in_flight: false, resets_at: TOMORROW });
    expect(decide({ ...quiet, user_day: 0.4, held_user: 0.1, held_until: UNTIL }, limits, now)).toMatchObject({ in_flight: false, resets_at: TOMORROW });
    expect(decide({ ...quiet, user_day: 0.3 }, limits, now)).toMatchObject({ in_flight: false, resets_at: TOMORROW });
    // 0.3 - 0.1 is just under 0.2 in floating point
    expect(decide({ ...quiet, user_day: 0.3, held_user: 0.1, held_until: UNTIL }, { ...limits, cap_user_day_usd: 0.2 }, now)).toMatchObject({ in_flight: false });
  });
  it('refusal() describes the scope the database refused on', () => {
    expect(refusal('app-user-day-calls', { ...quiet, app_user_day_calls: 5 }, limits, now)).toEqual({ allowed: false, scope: 'app-user-day-calls', spent: 5, cap: 3, resets_at: TOMORROW, in_flight: false });
    expect(refusal('app-user-day-calls', quiet, { ...limits, cap_app_user_day_calls: null }, now)).toMatchObject({ allowed: false, cap: 0, in_flight: false });
    // the cap was lowered after the gateway read it, so the sums look under it
    expect(refusal('app-day', { ...quiet, app_day: 1, held_until: null }, limits, now)).toMatchObject({ in_flight: false, resets_at: TOMORROW });
    expect(refusal('app-day', { ...quiet, app_day: 3 }, limits)).toMatchObject({ allowed: false, cap: 2 });
  });
  it('allowance() counts them', () => {
    expect(allowance({ ...quiet, app_user_day_calls: 2, held_app_user_calls: 1, held_until: UNTIL }, limits, now)).toMatchObject({ allowed: true, calls_left: 1 });
    expect(allowance({ ...quiet, app_user_day_calls: 3, held_app_user_calls: 1, held_until: UNTIL }, limits, now)).toMatchObject({ allowed: false, calls_left: 0, resets_at: SOON });
  });
});

describe('shutdownRow', () => {
  const err = { name: 'Shutdown', status: null, message: 'stopped' };
  it('estimates the input; counts max_tokens for a call that may have been answered, no output for a stream without an event', () => {
    const input_tokens = estimatePromptTokens(req());
    expect(shutdownRow(req(), 'u', err)).toEqual({ ...errorRow(req(), 'u', err), input_tokens, output_tokens: 1000, cost_usd: costUsd(HAIKU, { input_tokens, output_tokens: 1000 }), error: 'Shutdown: stopped; no answer yet: input_tokens is an estimate, output_tokens is max_tokens' });
    expect(shutdownRow(req({ stream: true }), 'u', err)).toEqual({ ...errorRow(req(), 'u', err), input_tokens, output_tokens: 0, cost_usd: costUsd(HAIKU, { input_tokens }), error: 'Shutdown: stopped; no answer yet: input_tokens is an estimate' });
  });
});

describe('openCall', () => {
  const over: Partial<ReserveRow> = { reservation_id: null, scope: 'app-user-day-calls', app_user_day_calls: 3 };
  const appOver: Partial<ReserveRow> = { reservation_id: null, scope: 'app-day', app_day: 2 };
  /** Scripted answers; `log` is every call that changes something, in order. */
  function fake(o: { free?: Partial<ReserveRow> | string; paid?: Partial<ReserveRow> | string; credits?: number; take?: number | null | string }) {
    const log: string[] = [];
    const out = (v: Partial<ReserveRow> | string) => (typeof v === 'string' ? { error: v } : { value: { ...quiet, reservation_id: 1, scope: null, ...v } });
    const db: ReserveDb = {
      async reserve(app, u, usd, credit) {
        log.push(`reserve ${app} ${u} ${usd} ${credit}`);
        return out((credit ? o.paid : o.free) ?? {});
      },
      async takeCredit(app, u) {
        log.push(`take ${app} ${u}`);
        return typeof o.take === 'string' ? { error: o.take } : { value: o.take === undefined ? 4 : o.take };
      },
      credits: async () => o.credits ?? 0,
      async settle(id, row) {
        log.push(`settle ${id} ${row ? row.error : 'release'}`);
      },
      async refund(app, u, note) {
        log.push(`refund ${app} ${u} ${note}`);
      },
    };
    return { log, open: () => openCall(db, req(), 'u', limits, () => now) };
  }
  const usd = holdUsd(req());
  const FREE = `reserve a u ${usd} false`;
  const PAID = `reserve a u ${usd} true`;
  const row = errorRow(req(), 'u', new Error('x'));

  it('reserves within the free allowance, and settles once', async () => {
    const f = fake({ credits: 5 });
    const call = await f.open();
    if (!call.ok) throw new Error('refused');
    expect(call.paid).toBe(false);
    await Promise.all([call.settle(row, 'note'), call.settle(row, 'note')]);
    expect(f.log).toEqual([FREE, 'settle 1 Error: x']); // no refund: no credit was taken
  });
  it('takes a credit past a cap of the person\'s, and refunds it only with a note', async () => {
    for (const [note, tail] of [[null, []], ['E', ['refund a u E']]] as const) {
      const f = fake({ free: over, credits: 1, paid: { reservation_id: 2 } });
      const call = await f.open();
      if (!call.ok) throw new Error('refused');
      expect(call.paid).toBe(true);
      await call.settle(row, note);
      await call.settle(row, 'again');
      expect(f.log).toEqual([FREE, PAID, 'take a u', 'settle 2 Error: x', ...tail]);
    }
  });
  it('refuses without credits, and on the app\'s caps whatever the credits', async () => {
    const none = fake({ free: over });
    expect(await none.open()).toMatchObject({ ok: false, refused: { scope: 'app-user-day-calls', resets_at: TOMORROW } });
    expect(none.log).toEqual([FREE]);
    const app = fake({ free: appOver, credits: 5 });
    expect(await app.open()).toMatchObject({ ok: false, refused: { scope: 'app-day' } });
    expect(app.log).toEqual([FREE]);
    // the app's cap filled up between the two reservations
    const late = fake({ free: over, credits: 5, paid: appOver });
    expect(await late.open()).toMatchObject({ ok: false, refused: { scope: 'app-day' } });
    expect(late.log).toEqual([FREE, PAID]);
  });
  it('releases the reservation when the last credit went to another call, or cannot be taken', async () => {
    const gone = fake({ free: over, credits: 1, take: null });
    expect(await gone.open()).toMatchObject({ ok: false, refused: { scope: 'app-user-day-calls' } });
    expect(gone.log.at(-1)).toBe('settle 1 release');
    const broken = fake({ free: over, credits: 1, take: 'db down' });
    expect(await broken.open()).toEqual({ ok: false, error: 'db down' });
    expect(broken.log.at(-1)).toBe('settle 1 release');
  });
  it('keeps a call paid with the last credit (balance 0 after it)', async () => {
    expect(await fake({ free: over, credits: 1, take: 0 }).open()).toMatchObject({ ok: true, paid: true });
  });
  it('makes no call when the database cannot reserve', async () => {
    expect(await fake({ free: 'no function' }).open()).toEqual({ ok: false, error: 'no function' });
    expect(await fake({ free: over, credits: 1, paid: 'gone' }).open()).toEqual({ ok: false, error: 'gone' });
    expect(await openCall({ reserve: async () => ({ error: 'x' }) } as unknown as ReserveDb, req(), 'u', limits)).toEqual({ ok: false, error: 'x' });
  });
});
