/**
 * Reservations (shared/0019; docs/platform.md, section 3). Before the model
 * call the gateway reserves what the call may cost, and one call, against
 * every cap; platform.llm_reserve decides and inserts under a lock, so calls
 * made together cannot all pass on the same sums. Afterwards the reservation
 * is replaced by the call's llm_usage row, or released. One that is never
 * settled (the worker died) expires after ten minutes.
 *
 * Pure: the database is passed in, so vitest runs this against a fake and
 * against a real Postgres; the Deno entry wires it to supabase-js.
 */
import { funding, refusal, type Limits, type Refusal, type Scope, type Spend } from './caps.ts';
import { costUsd } from './pricing.ts';
import type { UsageRow } from './request.ts';
import type { GatewayRequest } from './validate.ts';

/**
 * UTF-8 bytes of text per token. English is usually put at about 4 characters a
 * token, and the newer tokenizer can use up to 1.35 times as many tokens: 4 /
 * 1.35 is just under 3. Not measured on the gateway. Dense text (some scripts,
 * long numbers, minified code) can take more tokens than this.
 */
export const BYTES_PER_TOKEN = 3;
/** The most one image takes (4,784 visual tokens at high resolution), rounded up. */
export const IMAGE_TOKENS = 5_000;
/** Assumed for what the body's size does not bound: a document's pages, a file named by URL or id, a server-side tool. */
export const UNSIZED_TOKENS = 100_000;
/** The tokens the API adds itself (message framing, the tool-use prompt). */
export const OVERHEAD_TOKENS = 1_000;
/** The context window of the models in PRICES: no prompt is larger. */
export const MAX_PROMPT_TOKENS = 1_000_000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The tokens of a value's JSON, from its UTF-8 size. */
const textTokens = (v: unknown): number => Math.ceil(new TextEncoder().encode(JSON.stringify(v) ?? '').length / BYTES_PER_TOKEN);

function contentTokens(content: unknown): number {
  return Array.isArray(content) ? content.reduce((sum: number, b) => sum + blockTokens(b), 0) : textTokens(content);
}

function blockTokens(block: unknown): number {
  if (!isObject(block)) return textTokens(block);
  if (block.type === 'image') return textTokens({ ...block, source: null }) + IMAGE_TOKENS;
  if (block.type === 'document') {
    const source = isObject(block.source) ? block.source : {};
    // Text goes by its size. A PDF's pages do not: a small file can have many.
    return source.type === 'text' ? textTokens(block) : Math.max(textTokens(block), UNSIZED_TOKENS);
  }
  if (block.type === 'tool_result') return textTokens({ ...block, content: null }) + contentTokens(block.content);
  return textTokens(block);
}

/** The request's input tokens, estimated high: see BYTES_PER_TOKEN, IMAGE_TOKENS and UNSIZED_TOKENS. */
export function estimatePromptTokens(req: Pick<GatewayRequest, 'system' | 'messages' | 'tools'>): number {
  let n = OVERHEAD_TOKENS + contentTokens(req.system ?? '');
  for (const m of req.messages) n += isObject(m) ? textTokens({ ...m, content: null }) + contentTokens(m.content) : textTokens(m);
  for (const t of req.tools ?? []) {
    const server = isObject(t) && t.type !== undefined && t.type !== 'custom';
    n += textTokens(t) + (server ? UNSIZED_TOKENS : 0);
  }
  return Math.min(n, MAX_PROMPT_TOKENS);
}

/**
 * What a reservation holds: the estimated prompt, all of it written to the cache
 * (the dearest input rate), and max_tokens of output (thinking counts inside
 * it), at the prices costUsd() records the requested model with; for a model
 * outside the table those are the default model's.
 *
 * Meant to be a little above what an ordinary call can cost, not a bound: too
 * high a hold refuses people who share a cap. Dense text, or an answer from a
 * dearer fallback model, can cost more; the ledger then records the real cost,
 * and calls admitted meanwhile can end further above a dollar cap. The caps on
 * the number of calls are exact.
 */
export function holdUsd(req: GatewayRequest): number {
  return costUsd(req.model, { cache_creation_input_tokens: estimatePromptTokens(req), output_tokens: req.max_tokens });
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
  const amountUsd = holdUsd(req);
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
