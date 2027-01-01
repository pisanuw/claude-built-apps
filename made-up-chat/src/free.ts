// Free replies (AC-26 to AC-29): the browser's side. A press passes Cloudflare's bot check (Turnstile), then posts the
// same input as the own-key path, with the check's token, to the app's own function `/api/replies`, which calls the
// HintWise gateway with the app's key (netlify/functions/api.ts, src/server/replies.ts). Nothing here holds a secret:
// the site key is public. The check's script is loaded only after the first press for a free reply, and each request
// uses a token of its own (S2-3): the widget is reset before every request but the first.
import type { Outcome } from './ai';
import { REPLIES, REPLY_MAX, type ReplyInput } from './replies';

/** The build switch (SPEC section 6): free replies are offered only in a build with `VITE_FREE_REPLIES=on`. */
export const FREE_REPLIES_ON = import.meta.env.VITE_FREE_REPLIES === 'on';
/** The platform's public Turnstile site key (platform/supabase.json `turnstileSiteKey`), unless the build names another
 * in `VITE_TURNSTILE_SITE_KEY` (S2-3: a public value in target.yml `env`, so either answer to Q3 changes one line). */
export const PLATFORM_SITE_KEY = '0x4AAAAAAF7YqIR2_9E_hu1x';
export const SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || PLATFORM_SITE_KEY;
/** The action the function accepts a token for (AC-27). */
export const CHECK_ACTION = 'replies';
/** Explicit rendering: the widget is put in the panel by the first free press. */
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
export const REPLIES_PATH = '/api/replies';

/** The part of Cloudflare's `window.turnstile` this page uses. */
export interface TurnstileApi {
  render(
    el: HTMLElement,
    opts: {
      sitekey: string;
      action: string;
      size?: 'normal' | 'compact' | 'flexible';
      appearance?: 'always' | 'execute' | 'interaction-only';
      callback: (token: string) => void;
      'error-callback'?: () => boolean | void;
      'expired-callback'?: () => void;
      'timeout-callback'?: () => void;
    },
  ): string | null | undefined;
  reset(widgetId?: string): void;
  remove?(widgetId?: string): void;
}

/** Loads Cloudflare's script once per page and resolves with `window.turnstile`; a failed load may be tried again. */
export function turnstileLoader(doc: Document): () => Promise<TurnstileApi> {
  let loading: Promise<TurnstileApi> | null = null;
  return () => {
    const win = doc.defaultView as (Window & { turnstile?: TurnstileApi }) | null;
    if (win?.turnstile) return Promise.resolve(win.turnstile);
    if (loading) return loading;
    const mine = new Promise<TurnstileApi>((resolve, reject) => {
      const script = doc.createElement('script');
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.addEventListener('load', () => (win?.turnstile ? resolve(win.turnstile) : reject(new Error('The check did not start.'))));
      script.addEventListener('error', () => reject(new Error('The check did not load.')));
      doc.head.append(script);
    });
    loading = mine;
    mine.catch(() => {
      if (loading === mine) loading = null;
    });
    return mine;
  };
}

/** The width of Turnstile's normal widget; the compact one is 150 px (the template's rule). */
const NORMAL_WIDTH = 300;

const aborted = (): Error => new DOMException('The request was cancelled.', 'AbortError');

/**
 * The bot check in the panel's box. `token()` gives a token that no request has used: the widget is rendered on the
 * first call and reset on every later one, and a token that comes while nobody waits is dropped, never kept for later.
 */
export class BotCheck {
  private api: TurnstileApi | null = null;
  private id: string | null = null;
  private waiting: { resolve(token: string): void; reject(e: Error): void } | null = null;

  constructor(
    private readonly box: HTMLElement,
    private readonly load: () => Promise<TurnstileApi>,
    private readonly siteKey: string = SITE_KEY,
  ) {}

  async token(signal: AbortSignal): Promise<string> {
    const api = this.api ?? (this.api = await this.load());
    if (signal.aborted) throw aborted();
    return new Promise<string>((resolve, reject) => {
      // Only one request waits at a time (the panel disables the press); an older wait is dropped.
      this.waiting?.reject(aborted());
      const mine = { resolve, reject };
      this.waiting = mine;
      signal.addEventListener(
        'abort',
        () => {
          if (this.waiting !== mine) return;
          this.waiting = null;
          reject(aborted());
        },
        { once: true },
      );
      if (this.id === null) {
        const slot = document.createElement('div');
        this.box.replaceChildren(slot);
        this.id =
          api.render(slot, {
            sitekey: this.siteKey,
            action: CHECK_ACTION,
            size: this.box.clientWidth > 0 && this.box.clientWidth < NORMAL_WIDTH ? 'compact' : 'normal',
            // The widget shows itself only when the visitor has to do something.
            appearance: 'interaction-only',
            callback: (token) => this.settle(token),
            'error-callback': () => {
              this.fail();
              return true;
            },
            'timeout-callback': () => this.fail(),
          }) ?? null;
        if (this.id === null) this.fail();
      } else api.reset(this.id);
    });
  }

  private settle(token: string): void {
    const w = this.waiting;
    this.waiting = null;
    if (w && token) w.resolve(token);
    else if (w) w.reject(new Error('The check gave no token.'));
  }

  private fail(): void {
    const w = this.waiting;
    this.waiting = null;
    w?.reject(new Error('The check did not go through.'));
  }
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
/** A `resets_at` the page can show: an ISO 8601 time with a zone. */
export const readableTime = (v: unknown): v is string => typeof v == 'string' && v.length <= 40 && ISO.test(v) && !Number.isNaN(Date.parse(v));

/** The replies in the function's 200 answer, as the own-key path reads them: up to three non-blank strings, cut to fit
 * a message box. */
function repliesOf(data: unknown): string[] {
  const list = typeof data == 'object' && data !== null ? (data as { replies?: unknown }).replies : undefined;
  if (!Array.isArray(list)) return [];
  return list
    .filter((r): r is string => typeof r == 'string' && r.trim() !== '')
    .slice(0, REPLIES)
    .map((r) => {
      let out = '';
      for (const c of r.trim()) {
        if (out.length + c.length > REPLY_MAX) break;
        out += c;
      }
      return out;
    });
}

/**
 * The function's answer as an outcome (section 6's contract). A free reply never shows the own key's sentences for a
 * refused key, a limit, a 404 or another 4xx (AC-26): a cap is AC-29's, a refusal that another try cannot mend is
 * AC-28's (503, and any other 4xx, such as a function that is not there), and a 502 `upstream` or any other 5xx is
 * "Try again in a moment".
 */
export function readFreeAnswer(status: number, text: string): Outcome {
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // A body that is not JSON (a host's own error page): the status decides.
  }
  const error = typeof data == 'object' && data !== null ? (data as { error?: unknown }).error : undefined;
  if (status == 200) {
    const replies = repliesOf(data);
    return replies.length ? { kind: 'replies', replies } : { kind: 'failed', why: 'unreadable' };
  }
  if (status == 403) return { kind: 'failed', why: 'check' };
  if (status == 429) {
    const at = (data as { resets_at?: unknown } | null)?.resets_at;
    return readableTime(at) ? { kind: 'failed', why: 'cap', resetsAt: at } : { kind: 'failed', why: 'cap' };
  }
  if (status == 502 && error == 'unreadable') return { kind: 'failed', why: 'unreadable' };
  if (status == 502 && error == 'refused') return { kind: 'failed', why: 'declined' };
  if (status >= 400 && status < 500) return { kind: 'failed', why: 'off' };
  if (status == 503) return { kind: 'failed', why: 'off' };
  return { kind: 'failed', why: 'other' };
}

export interface FreeDeps {
  check: Pick<BotCheck, 'token'>;
  fetch?: typeof fetch;
}

/** One free request: a fresh token, then `POST /api/replies`. Never throws. */
export async function askFree(input: ReplyInput, signal: AbortSignal, deps: FreeDeps): Promise<Outcome> {
  let token: string;
  try {
    token = await deps.check.token(signal);
  } catch {
    return { kind: 'failed', why: signal.aborted ? 'cancelled' : 'check' };
  }
  if (signal.aborted) return { kind: 'failed', why: 'cancelled' };
  const doFetch = deps.fetch ?? fetch;
  try {
    const res = await doFetch(REPLIES_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ look: input.look, note: input.note, messages: input.messages, check: token }),
      signal,
    });
    const text = await res.text();
    return readFreeAnswer(res.status, text);
  } catch {
    return { kind: 'failed', why: signal.aborted ? 'cancelled' : 'connection' };
  }
}

const DAY_MS = 86_400_000;

/**
 * AC-29's "<local time>": "at 16:00" today, "tomorrow at 16:00", "on Friday at 16:00" within the week, else "on Friday,
 * 1 February at 16:00". The words are English, like the page; the clock (12 or 24 hours) and the zone are the
 * browser's unless given.
 */
export function startsAgain(at: Date, now: Date, opts: { locale?: string; timeZone?: string } = {}): string {
  const hourCycle = new Intl.DateTimeFormat(opts.locale, { hour: 'numeric', timeZone: opts.timeZone }).resolvedOptions().hourCycle;
  const twelve = hourCycle == 'h12' || hourCycle == 'h11';
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: opts.timeZone, ...o });
  // "4:00 PM" on a 12-hour clock, "16:00" on a 24-hour one.
  const time = new Intl.DateTimeFormat(twelve ? 'en-US' : 'en-GB', { timeZone: opts.timeZone, hour: 'numeric', minute: '2-digit' }).format(at);
  const ymd = (d: Date): [number, number, number] => {
    const p = fmt({ year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
    const n = (t: string) => Number(p.find((x) => x.type == t)?.value);
    return [n('year'), n('month'), n('day')];
  };
  const [y, m, d] = ymd(now);
  // Calendar days between now and then in that zone, counted on plain dates so a clock change cannot shift them.
  const [ay, am, ad] = ymd(at);
  const days = Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(y, m - 1, d)) / DAY_MS);
  if (days <= 0) return `at ${time}`;
  if (days == 1) return `tomorrow at ${time}`;
  const weekday = fmt({ weekday: 'long' }).format(at);
  if (days < 7) return `on ${weekday} at ${time}`;
  return `on ${weekday}, ${fmt({ day: 'numeric', month: 'long' }).format(at)} at ${time}`;
}
