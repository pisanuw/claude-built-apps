/**
 * The deck maker's reply parser (AC-50). It reads every content block by its `type` (never `content[0]`), joins the
 * text blocks, finds the JSON (plain, in a code fence, or with text around it), and keeps the valid unique cards up to
 * the count asked for. A card the kid-safe check marks is dropped; a clue it marks, or one too long, is dropped and its
 * card kept. Linear in the reply's length, which is capped before parsing.
 */
import { checkText, drawable, type CardIn } from './kidsafe';
import { LIMITS } from './limits';
import { cardKey } from './parse';

/** A reply longer than this is not parsed (the request's 5,000 tokens of output are far less). */
export const REPLY_MAX_CHARS = 200_000;

export interface ReplyDropped {
  /** Not an object with a text `t`, or empty. */
  invalid: number;
  tooLong: number;
  repeated: number;
  notKidSafe: number;
  /** Clues left out (marked by the check, too long or not text); their cards are kept. */
  clues: number;
  /** Good cards beyond the count asked for. */
  beyondCount: number;
}

export type ReplyResult =
  | { kind: 'cards'; cards: CardIn[]; dropped: ReplyDropped }
  | { kind: 'refused' }
  | { kind: 'error'; reason: 'no_json' | 'not_a_list' | 'too_long' | 'cut_off' };

export interface ReplyMessage {
  content?: unknown;
  stop_reason?: unknown;
}

const tidy = (s: string) => drawable(s).replace(/\s+/gu, ' ').trim();
const chars = (s: string) => Array.from(s).length;

/** The text blocks of a reply, each read by its `type`, joined. */
export function replyText(message: ReplyMessage): string {
  if (!Array.isArray(message.content)) return '';
  let out = '';
  for (const b of message.content as unknown[]) {
    if (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string') out += (b as { text: string }).text;
  }
  return out;
}

const parse = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};

/** How many `{` the parser tries as the start of the answer when the simpler readings fail (Manager's observation 4). */
export const MAX_STARTS = 32;

/**
 * The index of the `}` that closes the object opening at `start`, reading strings and their escapes, or -1 when the
 * text ends first. One pass from `start`.
 */
export function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isAnswer = (v: unknown): v is Record<string, unknown> => isObject(v) && ('cards' in v || 'refused' in v);

/**
 * The answer found as JSON: the whole text, a code fence's inside, the text from the first `{` to the last `}`, or
 * else the first of up to 32 balanced objects that holds `cards` or `refused` (so a brace in the prose before it does
 * not hide it).
 */
export function findJson(text: string): Record<string, unknown> | null {
  const tries: string[] = [text.trim()];
  const fence = text.indexOf('```');
  if (fence !== -1) {
    const start = text.indexOf('\n', fence);
    const end = start === -1 ? -1 : text.indexOf('```', start);
    if (end !== -1) tries.push(text.slice(start + 1, end));
  }
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) tries.push(text.slice(first, last + 1));
  for (const t of tries) {
    const v = parse(t);
    if (isObject(v)) return v;
  }
  for (let at = first, n = 0; at !== -1 && n < MAX_STARTS; at = text.indexOf('{', at + 1), n++) {
    const end = objectEnd(text, at);
    // A brace that never closes (a stray "{" in the prose) is skipped, not the end of the search (R4.2-2, D-101).
    if (end === -1) continue;
    const v = parse(text.slice(at, end + 1));
    if (isAnswer(v)) return v;
  }
  return null;
}

/**
 * The complete cards of a reply cut off at max_tokens (R4.1-9): each whole `{...}` in the `cards` array before the cut.
 * Null when the reply has no `cards` array.
 */
export function cutOffCards(text: string): unknown[] | null {
  const key = text.indexOf('"cards"');
  if (key === -1) return null;
  let i = text.indexOf('[', key);
  if (i === -1) return null;
  const out: unknown[] = [];
  for (i++; i < text.length; ) {
    const c = text[i];
    if (c === ' ' || c === ',' || c === '\n' || c === '\r' || c === '\t') i++;
    else if (c === '{') {
      const end = objectEnd(text, i);
      if (end === -1) break;
      out.push(parse(text.slice(i, end + 1)));
      i = end + 1;
    } else break;
  }
  return out;
}

export function parseReply(message: ReplyMessage, count: number): ReplyResult {
  if (message.stop_reason === 'refusal') return { kind: 'refused' };
  const text = replyText(message);
  if (text.length > REPLY_MAX_CHARS) return { kind: 'error', reason: 'too_long' };
  const json = findJson(text);
  let items: unknown[];
  if (!json) {
    const cut = message.stop_reason === 'max_tokens' ? cutOffCards(text) : null;
    if (!cut || cut.length === 0) return { kind: 'error', reason: message.stop_reason === 'max_tokens' ? 'cut_off' : 'no_json' };
    items = cut;
  } else {
    if (json.refused === true) return { kind: 'refused' };
    if (!Array.isArray(json.cards)) return { kind: 'error', reason: 'not_a_list' };
    items = json.cards as unknown[];
  }
  const dropped: ReplyDropped = { invalid: 0, tooLong: 0, repeated: 0, notKidSafe: 0, clues: 0, beyondCount: 0 };
  const cards: CardIn[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const raw = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : null;
    const t = raw && typeof raw.t === 'string' ? tidy(raw.t) : '';
    if (t === '') {
      dropped.invalid++;
      continue;
    }
    if (chars(t) > LIMITS.cardText) dropped.tooLong++;
    else if (checkText(t).length) dropped.notKidSafe++;
    else if (seen.has(cardKey(t))) dropped.repeated++;
    else if (cards.length >= count) dropped.beyondCount++;
    else {
      seen.add(cardKey(t));
      const h = typeof raw!.h === 'string' ? tidy(raw!.h) : '';
      const clueOk = h !== '' && chars(h) <= LIMITS.hintText && checkText(h).length === 0;
      if (raw!.h !== undefined && raw!.h !== null && raw!.h !== '' && !clueOk) dropped.clues++;
      cards.push(clueOk ? { t, h } : { t });
    }
  }
  return { kind: 'cards', cards, dropped };
}

/** The total dropped. */
export function droppedCount(d: ReplyDropped): number {
  return d.invalid + d.tooLong + d.repeated + d.notKidSafe + d.beyondCount;
}
