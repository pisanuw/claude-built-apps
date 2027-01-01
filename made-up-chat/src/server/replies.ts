// The function `/api/replies` (AC-27, AC-28, AC-29; SPEC section 6, "The function's contract"). It builds the prompt
// itself with the module the own-key path uses (src/replies.ts), so a caller cannot set a system prompt, a model or a
// length; checks the size and the limits before it parses or calls anything; checks the Cloudflare token once; and
// calls the HintWise gateway for app `made-up-chat` in app-key mode. It writes nothing to a log: no message, note,
// reply, token or key, and no error text either. netlify/functions/api.ts only turns Netlify's event into `Req`.
import { LAST_MESSAGES, NOTE_MAX, TEXT_MAX, readReplies, requestBody, type ReplyInput, type Who } from '../replies';
import type { Look } from '../chat';

export const APP = 'made-up-chat';
/** The gateway (docs/platform.md section 3), on the platform's Supabase address (platform/supabase.json `url`). */
export const GATEWAY_URL = 'https://auth.hintwise.org/functions/v1/llm-gateway';
/** The platform's public anon key (platform/supabase.json `anonKey`): app-key mode sends it as the bearer. Public by
 * design; the secret is the app key. */
export const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
/** The header that carries the app's secret (platform/src/gateway/anon.ts `ANON_HEADER`). */
export const APP_KEY_HEADER = 'x-hintwise-app-key';
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** A token passes only when solved with this action on this hostname (AC-27). */
export const CHECK_ACTION = 'replies';
export const CHECK_HOSTNAME = 'made-up-chat.hintwise.org';
/** Section 6: the body is at most 64,000 bytes (20 messages of 500 four-byte characters, the note and the token). */
export const BODY_MAX = 64_000;
/** Turnstile tokens are at most 2,048 characters (the platform's sign-in check, platform/src/signin/turnstile.ts). */
export const TOKEN_MAX = 2048;
/** The gateway's answer is read only up to this size; more is not a Messages API answer of 1,024 tokens. */
const ANSWER_MAX = 1_000_000;
/** Netlify stops a synchronous function after 10 s: the two calls share a budget a little under that (D-46). */
export const BUDGET_MS = 9_500;
export const SITEVERIFY_MS = 4_000;

export interface Env {
  /** The app key the gateway knows by its sha256 (the repository secret of the same name, section 6). */
  MADE_UP_CHAT_APP_KEY?: string;
  /** The bot check's secret (Q3: the platform's TURNSTILE_SECRET_KEY, or one of the app's own). */
  TURNSTILE_SECRET_KEY?: string;
}

export interface Req {
  method: string;
  path: string;
  body: string | null;
  /** The visitor's address, passed to the bot check only (never logged or stored here). */
  ip?: string | null;
  /** The body was too large to be handed over (a base64 body over the cap is not decoded). */
  tooLarge?: boolean;
}

export interface Res {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface ServerDeps {
  fetch: typeof fetch;
  /** Milliseconds; tests move it. */
  now?: () => number;
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const answer = (status: number, body: unknown, extra: Record<string, string> = {}): Res => ({ status, headers: { ...HEADERS, ...extra }, body: JSON.stringify(body) });

export type Refusal = 'bad_request' | 'bot_check' | 'method' | 'cap' | 'unreadable' | 'refused' | 'upstream' | 'off';

const LOOKS: readonly Look[] = ['web', 'code', 'whatsapp'];
const WHO: readonly Who[] = ['me', 'them'];

/** True when `s` has at most `n` code points; stops counting at `n + 1`. */
function atMostCodePoints(s: string, n: number): boolean {
  if (s.length <= n) return true;
  let k = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    // A high surrogate followed by a low one is one code point.
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    if (++k > n) return false;
  }
  return true;
}

/**
 * The request as section 6 allows it, or null: `look`, `note` (0 to 200 code points), `messages` (1 to 20 of
 * `{who, text}`, text 1 to 500 code points and not blank, the last one `me`) and `check` (the token). Any other field is
 * ignored: the function builds the prompt, the model and the length itself.
 */
export function parseRequest(body: string): { input: ReplyInput; check: string } | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data != 'object' || data === null || Array.isArray(data)) return null;
  const { look, note, messages, check } = data as Record<string, unknown>;
  if (typeof look != 'string' || !LOOKS.includes(look as Look)) return null;
  if (typeof note != 'string' || !atMostCodePoints(note, NOTE_MAX)) return null;
  if (typeof check != 'string' || !check || check.length > TOKEN_MAX) return null;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > LAST_MESSAGES) return null;
  const out: ReplyInput['messages'] = [];
  for (const m of messages) {
    if (typeof m != 'object' || m === null) return null;
    const { who, text } = m as Record<string, unknown>;
    if (typeof who != 'string' || !WHO.includes(who as Who)) return null;
    if (typeof text != 'string' || !text.trim() || !atMostCodePoints(text, TEXT_MAX)) return null;
    out.push({ who: who as Who, text });
  }
  if (out[out.length - 1].who != 'me') return null;
  return { input: { look: look as Look, note, messages: out }, check };
}

/** Cloudflare's check of one token, once (a token is single-use): success, the action `replies`, this app's hostname. */
export async function verifyCheck(doFetch: typeof fetch, secret: string, token: string, ip: string | null | undefined, signal: AbortSignal): Promise<boolean> {
  const form = new URLSearchParams({ secret, response: token });
  if (ip) form.set('remoteip', ip);
  try {
    const res = await doFetch(SITEVERIFY_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown; action?: unknown; hostname?: unknown } | null;
    return data?.success === true && data.action === CHECK_ACTION && data.hostname === CHECK_HOSTNAME;
  } catch {
    // Unreachable, too slow, or not JSON: the check did not pass.
    return false;
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const readableTime = (v: unknown): v is string => typeof v == 'string' && v.length <= 40 && ISO.test(v) && !Number.isNaN(Date.parse(v));

/** A failure of the model call that another try may mend (section 6: 408, 409, 429, 5xx, or no answer at all). */
const retryable = (status: unknown): boolean => typeof status != 'number' || status == 408 || status == 409 || status == 429 || status >= 500 || status < 400;

/** The gateway's answer, as this function's (section 6's table). */
export function fromGateway(status: number, text: string): Res {
  let data: unknown = null;
  try {
    data = text.length <= ANSWER_MAX ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  const obj = typeof data == 'object' && data !== null ? (data as Record<string, unknown>) : null;
  if (status == 200) {
    if (!obj) return answer(502, { error: 'unreadable' });
    const read = readReplies(obj as Parameters<typeof readReplies>[0]);
    if (read.kind == 'replies') return answer(200, { replies: read.replies });
    return answer(502, { error: read.kind == 'declined' ? 'refused' : 'unreadable' });
  }
  // A cap: the time it resets, when the gateway gave a readable one (AC-29).
  if (status == 429) return answer(429, readableTime(obj?.resets_at) ? { error: 'cap', resets_at: obj.resets_at } : { error: 'cap' });
  // The model call failed: a refusal that another try cannot mend is the app's own setting, not the visitor's (CR-6).
  if (status == 502 && obj?.error == 'upstream') return retryable(obj.status) ? answer(502, { error: 'upstream' }) : answer(503, { error: 'off' });
  // The gateway refused the app: row absent or off, a wrong app key, a model not allowed, a body it will not take.
  if (status >= 400 && status < 500) return answer(503, { error: 'off' });
  return answer(502, { error: 'upstream' });
}

/** The path under `/api`, whether Netlify hands over the address asked for or the function's own. */
export function route(path: string): string {
  const p = path.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '/api').replace(/\/+$/, '');
  return p || '/';
}

/** One request to the function. Never throws; never logs. */
export async function handle(req: Req, env: Env, deps: ServerDeps): Promise<Res> {
  const path = route(req.path);
  if (path == '/api/health') return answer(200, { status: 'ok' });
  if (path != '/api/replies') return answer(404, { error: 'not_found' });
  if (req.method != 'POST') return answer(405, { error: 'method' }, { allow: 'POST' });
  const appKey = env.MADE_UP_CHAT_APP_KEY?.trim();
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  // AC-28: not set up, so switched off; nothing is read or called.
  if (!appKey || !secret) return answer(503, { error: 'off' });
  const body = req.body ?? '';
  // The size cap before the body is parsed: a UTF-8 byte is at least one UTF-16 unit, so more units is too large.
  if (req.tooLarge || body.length > BODY_MAX || new TextEncoder().encode(body).length > BODY_MAX) return answer(413, { error: 'bad_request' });
  const parsed = parseRequest(body);
  if (!parsed) return answer(400, { error: 'bad_request' });
  const now = deps.now ?? Date.now;
  const start = now();
  if (!(await verifyCheck(deps.fetch, secret, parsed.check, req.ip, AbortSignal.timeout(SITEVERIFY_MS)))) return answer(403, { error: 'bot_check' });
  const left = Math.max(1, BUDGET_MS - (now() - start));
  let res: Response;
  let text: string;
  try {
    res = await deps.fetch(GATEWAY_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${ANON_KEY}`, [APP_KEY_HEADER]: appKey, 'content-type': 'application/json' },
      body: JSON.stringify({ app: APP, ...requestBody(parsed.input) }),
      signal: AbortSignal.timeout(left),
    });
    text = await res.text();
  } catch {
    // No answer in time, or none at all: another try may get one.
    return answer(502, { error: 'upstream' });
  }
  return fromGateway(res.status, text);
}
