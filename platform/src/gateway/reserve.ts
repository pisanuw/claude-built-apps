/**
 * Reservations (shared/0019; docs/platform.md, section 3). Before the model
 * call the gateway reserves the most the call can cost, and one call, against
 * every cap; platform.llm_reserve decides and inserts under a lock, so calls
 * made together cannot all pass on the same sums. Afterwards the reservation
 * is replaced by the call's llm_usage row, or released. One that is never
 * settled (the worker died) expires after ten minutes.
 *
 * Pure: the database is passed in, so vitest runs this against a fake and
 * against a real Postgres; the Deno entry wires it to supabase-js.
 */
import { funding, refusal, type Limits, type Refusal, type Scope, type Spend } from './caps.ts';
import { costUsd, DEFAULT_MODEL, FALLBACK_MODELS } from './pricing.ts';
import type { UsageRow } from './request.ts';
import type { GatewayRequest } from './validate.ts';

/** The most one image takes (4,784 visual tokens at high resolution), rounded up. */
export const IMAGE_TOKENS = 5_000;
/** Assumed for what the body's size does not bound: a document's pages, a file named by URL or id, a server-side tool. */
export const UNSIZED_TOKENS = 100_000;
/** The tokens the API adds itself (message framing, the tool-use prompt). */
export const OVERHEAD_TOKENS = 1_000;
/** The context window of the models in PRICES: no prompt is larger. */
export const MAX_PROMPT_TOKENS = 1_000_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A token is at least one byte of text, so the UTF-8 size of the JSON bounds its tokens. */
const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v) ?? '').length;

function contentTokens(content: unknown): number {
  return Array.isArray(content) ? content.reduce((sum: number, b) => sum + blockTokens(b), 0) : bytes(content);
}

function blockTokens(block: unknown): number {
  if (!isObject(block)) return bytes(block);
  if (block.type === 'image') return bytes({ ...block, source: null }) + IMAGE_TOKENS;
  if (block.type === 'document') {
    const source = isObject(block.source) ? block.source : {};
    // Text is bounded by its size. A PDF's pages are not: a small file can have many.
    return source.type === 'text' ? bytes(block) : Math.max(bytes(block), UNSIZED_TOKENS);
  }
  if (block.type === 'tool_result') return bytes({ ...block, content: null }) + contentTokens(block.content);
  return bytes(block);
}

/** At most how many input tokens the request has: a bound for text and images, an assumption for UNSIZED_TOKENS. */
export function maxPromptTokens(req: Pick<GatewayRequest, 'system' | 'messages' | 'tools'>): number {
  let n = OVERHEAD_TOKENS + contentTokens(req.system ?? '');
  for (const m of req.messages) n += isObject(m) ? bytes({ ...m, content: null }) + contentTokens(m.content) : bytes(m);
  for (const t of req.tools ?? []) {
    const server = isObject(t) && t.type !== undefined && t.type !== 'custom';
    n += bytes(t) + (server ? UNSIZED_TOKENS : 0);
  }
  return Math.min(n, MAX_PROMPT_TOKENS);
}

/**
 * What a reservation holds: the whole prompt written to the cache (the dearest
 * input rate) and max_tokens of output (thinking counts inside it), at the
 * gateway's own prices. A model with a server-side fallback may be answered,
 * and recorded, at the default model's prices, so it holds the dearer of the
 * two. A model outside the table is held at the default model's prices, the
 * ones costUsd() records it with.
 */
export function worstCaseUsd(req: GatewayRequest): number {
  const usage = { cache_creation_input_tokens: maxPromptTokens(req), output_tokens: req.max_tokens };
  const own = costUsd(req.model, usage);
  return FALLBACK_MODELS.includes(req.model) ? Math.max(own, costUsd(DEFAULT_MODEL, usage)) : own;
}

/** The row platform.llm_reserve returns. */
export type ReserveRow = Spend & { reservation_id: number | string | null; scope: Scope | null };

type Result<T> = { value: T } | { error: string };

/** The database calls the flow needs; each reports an error instead of throwing. */
export interface ReserveDb {
  reserve(app: string, userId: string, amountUsd: number, credit: boolean): Promise<Result<ReserveRow>>;
  /** platform.credit_reserve: the balance after, or null when the person has none. */
  takeCredit(app: string, userId: string): Promise<Result<number | null>>;
  credits(app: string, userId: string): Promise<number>;
  /** platform.llm_settle: a null row only releases. Logs its own error. */
  settle(reservationId: number | string, row: UsageRow | null): Promise<void>;
  refund(app: string, userId: string, note: string): Promise<void>;
}

export interface OpenCall {
  ok: true;
  /** Paid with one of the person's credits. */
  paid: boolean;
  /**
   * Ends the call: writes its row in place of the reservation and, with a
   * refund note, gives the credit back. Only the first of several does
   * anything (the answer and the worker's shutdown can race).
   */
  settle(row: UsageRow, refundNote?: string | null): Promise<void>;
}

export type OpenResult = OpenCall | { ok: false; error: string } | { ok: false; refused: Refusal };

/**
 * Reserves a call within the free allowance, or, once a cap of the person's is
 * reached, with one of their credits. A paid call reserves against the app's
 * caps before the credit is taken, so a refusal never touches the balance.
 */
export async function openCall(db: ReserveDb, req: GatewayRequest, userId: string, limits: Limits, now: () => Date = () => new Date()): Promise<OpenResult> {
  const amountUsd = worstCaseUsd(req);
  const opened = (id: number | string, paid: boolean): OpenCall => {
    let settled = false;
    return {
      ok: true,
      paid,
      async settle(row, refundNote = null) {
        if (settled) return;
        settled = true;
        await db.settle(id, row);
        if (paid && refundNote !== null) await db.refund(req.app, userId, refundNote);
      },
    };
  };
  const refuse = (row: ReserveRow): Refusal => refusal(row.scope as Scope, row, limits, now());

  const free = await db.reserve(req.app, userId, amountUsd, false);
  if ('error' in free) return { ok: false, error: free.error };
  if (free.value.reservation_id !== null) return opened(free.value.reservation_id, false);
  const refused = refuse(free.value);
  if (funding(refused, 1) === 'refuse' || (await db.credits(req.app, userId)) <= 0) return { ok: false, refused };

  const held = await db.reserve(req.app, userId, amountUsd, true);
  if ('error' in held) return { ok: false, error: held.error };
  const id = held.value.reservation_id;
  if (id === null) return { ok: false, refused: refuse(held.value) };
  const credit = await db.takeCredit(req.app, userId);
  if ('value' in credit && credit.value !== null) return opened(id, true);
  await db.settle(id, null);
  return 'error' in credit ? { ok: false, error: credit.error } : { ok: false, refused };
}
