/**
 * Making a deck from a topic (AC-51 to AC-56): the checks before any request, one call through the gateway or with
 * the person's own key, the 60-second limit and "Cancel", and every answer turned into a sentence. The calls come in
 * through `MakerCalls`, so the tests use fakes; the page draws what `makeDeck` returns.
 */
import { buildRequest, cleanTopic, type MakeOptions, type MakerRequest } from '../core/prompt';
import { checkText, type CardIn } from '../core/kidsafe';
import { parseReply, type ReplyDropped, type ReplyMessage } from '../core/reply';
import { MESSAGES } from '../core/messages';
import { LIMITS } from '../core/limits';
import { ask, CapReached, checkAllowance, GatewayError, LlmUnavailable, type Allowance, type AskDeps } from './llm';

export type MakeMode = 'gateway' | 'byok';

/** The two calls the maker makes; the defaults wrap src/lib/llm.ts. */
export interface MakerCalls {
  /** One model call: through the gateway with the session token, or straight to api.anthropic.com with the saved key. */
  ask(req: MakerRequest, mode: MakeMode, signal: AbortSignal): Promise<ReplyMessage>;
  /** The gateway's check mode. */
  check(signal: AbortSignal): Promise<Allowance>;
}

/**
 * The calls through src/lib/llm.ts: a make in the mode the page chose (the gateway with the session token and
 * `app: 'share-a-deck'`, or the saved key straight to api.anthropic.com), and the gateway's check mode.
 */
export function llmCalls(deps: Pick<AskDeps, 'storage' | 'fetch' | 'getToken' | 'createAnthropic' | 'gatewayUrl'> = {}): MakerCalls {
  return {
    ask: (req, mode, signal) => ask(req, { ...deps, mode, signal }),
    check: (signal) => checkAllowance({ fetch: deps.fetch, getToken: deps.getToken, gatewayUrl: deps.gatewayUrl, signal }),
  };
}

export interface Timers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
}

/** A make stops here (AC-55). */
export const MAKE_TIMEOUT_MS = 60_000;
/** Fewer good cards than this and no deck is made (AC-56). */
export const MIN_GOOD_CARDS = 12;

/** What the page offers beside a sentence. */
export type Offer = 'tryAgain' | 'ownKey' | 'typeList' | 'signIn';

export type MakeResult =
  | { kind: 'deck'; title: string; cards: CardIn[]; dropped: ReplyDropped }
  | { kind: 'stopped'; sentence: string; offers: Offer[] };

const CAP_WORDS: Readonly<Record<string, string>> = {
  'app-user-day': 'Your daily allowance in this app is used up',
  'app-user-day-calls': 'Your daily allowance in this app is used up',
  'app-user-week': 'Your weekly allowance in this app is used up',
  'app-user-week-calls': 'Your weekly allowance in this app is used up',
  'user-day': 'Your daily HintWise allowance is used up',
  'app-day': "This app's shared allowance is used up",
  'app-week': "This app's shared allowance is used up",
  'app-month': "This app's shared allowance is used up",
};

/** "14:00", or "Mon 01:00" when the time is not on today's local date. */
export function localTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** The 429 answer in words (AC-52): which allowance, and when it comes back in the person's local time. */
export function capSentence(scope: string, resetsAt: string | null, now: Date = new Date()): string {
  const words = CAP_WORDS[scope] ?? 'Your allowance for making decks is used up';
  const at = resetsAt ? localTime(resetsAt, now) : '';
  return at ? `${words}. It comes back at ${at}.` : `${words}.`;
}

/**
 * "3 deck makes left today, new ones at 01:00" from the check (AC-51); null when the gateway counts no calls. When the
 * week's calls cap is the one that binds (fewer left than the day's), the number is the week's, so the line says so:
 * "2 deck makes left this week, new ones on Mon at 01:00" (R4.1-7, D-96).
 */
export function allowanceLine(a: Allowance, now: Date = new Date()): string | null {
  if (a.calls_left === null) return null;
  const calls = (a.limits ?? []).filter((l) => l.unit === 'calls');
  const binding = calls.reduce<(typeof calls)[number] | null>((best, l) => (!best || l.cap - l.used < best.cap - best.used ? l : best), null);
  const n = a.calls_left;
  const makes = `${n} deck ${n === 1 ? 'make' : 'makes'}`;
  if (binding?.scope === 'app-user-week-calls') {
    const d = new Date(binding.resets_at);
    if (Number.isNaN(d.getTime())) return `${makes} left this week`;
    return `${makes} left this week, new ones on ${d.toLocaleDateString([], { weekday: 'short' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }
  const at = binding ? localTime(binding.resets_at, now) : a.resets_at ? localTime(a.resets_at, now) : '';
  return `${makes} left today${at ? `, new ones at ${at}` : ''}`;
}

/** True when the gateway refused because the app's row is not switched on (403 `{ error: 'app' }`). */
export function isAppOff(err: unknown): boolean {
  return err instanceof GatewayError && err.status === 403 && (err.body as { error?: unknown } | null)?.error === 'app';
}

const statusOf = (err: unknown): number | null => {
  const s = (err as { status?: unknown } | null)?.status;
  return typeof s === 'number' ? s : null;
};

/** A failed call in words, with what to offer (AC-52, AC-55): never the error's own text or a stack. */
export function errorResult(err: unknown, mode: MakeMode, now: Date = new Date()): { sentence: string; offers: Offer[] } {
  const alternatives: Offer[] = mode === 'gateway' ? ['ownKey', 'typeList'] : ['typeList'];
  if (err instanceof CapReached) return { sentence: capSentence(err.scope, err.resetsAt, now), offers: ['ownKey', 'typeList'] };
  if (isAppOff(err)) return { sentence: MESSAGES.notSwitchedOn, offers: ['ownKey', 'typeList'] };
  if (err instanceof LlmUnavailable) return { sentence: mode === 'gateway' ? MESSAGES.signInOrKey : MESSAGES.keyEmpty, offers: mode === 'gateway' ? ['signIn', 'ownKey'] : ['ownKey'] };
  const status = statusOf(err);
  if (status === null) return { sentence: MESSAGES.networkFailed, offers: ['tryAgain', ...alternatives] };
  if (status === 401) return mode === 'gateway' ? { sentence: MESSAGES.sessionEnded, offers: ['signIn', 'ownKey'] } : { sentence: MESSAGES.keyRefused, offers: ['ownKey', 'typeList'] };
  if (mode === 'byok' && status === 429) return { sentence: MESSAGES.keyLimited, offers: ['tryAgain', 'typeList'] };
  // An own key with no credit left gets 400 or 402 (billing_error), one without access to the model 403 or 404: trying
  // again fails the same way (R4.1-6, D-95, D-99).
  if (mode === 'byok' && (status === 400 || status === 402 || status === 403 || status === 404)) return { sentence: MESSAGES.keyRequestRefused, offers: ['ownKey', 'typeList'] };
  if (status === 529) return { sentence: MESSAGES.modelBusy, offers: ['tryAgain', ...alternatives] };
  if (status === 500) return { sentence: MESSAGES.serverError, offers: ['tryAgain', ...alternatives] };
  if (status === 502) return { sentence: MESSAGES.upstreamError, offers: ['tryAgain', ...alternatives] };
  return { sentence: MESSAGES.otherError(status), offers: ['tryAgain', ...alternatives] };
}

/** The checks before any request (AC-56): a topic, kid-safe, with no link. Null when it may be sent. */
export function topicProblem(topic: string): string | null {
  const t = topic.trim();
  // What is sent is the cleaned topic: one of only angle brackets or controls would reach the model empty (R4.1-10).
  if (!t || !cleanTopic(t)) return MESSAGES.topicEmpty;
  const flags = checkText(t);
  if (flags.some((f) => f !== 'link')) return MESSAGES.topicNotKidSafe;
  if (flags.includes('link')) return MESSAGES.topicLink;
  return null;
}

/** The deck's title from the topic typed into the maker, cut to 60 characters (AC-51). */
export function titleFromTopic(topic: string): string {
  return Array.from(topic.replace(/\s+/gu, ' ').trim()).slice(0, LIMITS.deckTitle).join('').trim();
}

/**
 * One make. Resolves with the deck or with what stopped it; never rejects. `signal` is the page's "Cancel" (and a
 * change of person); the 60-second limit aborts the call too, and an answer that comes after either is dropped.
 */
export async function makeDeck(form: MakeOptions, mode: MakeMode, calls: MakerCalls, timers: Timers, signal: AbortSignal, now: () => Date = () => new Date()): Promise<MakeResult> {
  // The form as it was pressed: what is typed or chosen while the answer is awaited changes nothing (R4.1-2).
  const o: MakeOptions = { ...form };
  const problem = topicProblem(o.topic);
  if (problem) return { kind: 'stopped', sentence: problem, offers: [] };
  const ctl = new AbortController();
  let timedOut = false;
  const onCancel = () => ctl.abort();
  signal.addEventListener('abort', onCancel);
  let timer: unknown = null;
  const limit = new Promise<'timeout'>((resolve) => {
    timer = timers.setTimeout(() => {
      timedOut = true;
      ctl.abort();
      resolve('timeout');
    }, MAKE_TIMEOUT_MS);
  });
  const cancelled = new Promise<'cancelled'>((resolve) => {
    if (signal.aborted) resolve('cancelled');
    signal.addEventListener('abort', () => resolve('cancelled'));
  });
  try {
    const call = calls.ask(buildRequest(o), mode, ctl.signal).then(
      (m) => ({ ok: true as const, m }),
      (e: unknown) => ({ ok: false as const, e }),
    );
    const first = await Promise.race([call, limit, cancelled]);
    if (signal.aborted || first === 'cancelled') return { kind: 'stopped', sentence: MESSAGES.cancelled, offers: [] };
    if (timedOut || first === 'timeout') return { kind: 'stopped', sentence: MESSAGES.tooLongWait, offers: ['tryAgain', 'typeList'] };
    if (!first.ok) return { kind: 'stopped', ...errorResult(first.e, mode, now()) };
    const r = parseReply(first.m, o.count);
    if (r.kind === 'refused') return { kind: 'stopped', sentence: MESSAGES.modelRefused, offers: [] };
    if (r.kind === 'error') return { kind: 'stopped', sentence: MESSAGES.badReply, offers: ['tryAgain', 'typeList'] };
    if (r.cards.length < MIN_GOOD_CARDS) return { kind: 'stopped', sentence: MESSAGES.tooFewBack, offers: ['typeList'] };
    return { kind: 'deck', title: titleFromTopic(o.topic), cards: r.cards, dropped: r.dropped };
  } finally {
    timers.clearTimeout(timer);
    signal.removeEventListener('abort', onCancel);
  }
}
