/**
 * Spending caps for the LLM gateway (docs/platform.md, section 3). Pure:
 * takes the sums from platform.llm_spend_and_held (shared/0019) and the app's
 * limits, returns a decision. platform.llm_reserve applies the same checks in
 * the same order under a lock; the check mode uses decide() here. Windows are the UTC day, the ISO week (Monday 00:00 UTC) and the
 * calendar month, matching date_trunc(..., 'UTC') in the SQL.
 */

export type Scope =
  | 'app-day'
  | 'app-week'
  | 'app-month'
  | 'app-user-week-calls'
  | 'app-user-week'
  | 'app-user-day-calls'
  | 'app-user-day'
  | 'user-day';

/** Row returned by platform.llm_spend; PostgREST may deliver numerics as strings. */
export interface Spend {
  app_day: number | string;
  app_week: number | string;
  app_month: number | string;
  user_day: number | string;
  /** The user's spend in this app (platform.llm_spend_app_user, 0006); absent from the older llm_spend. */
  app_user_day?: number | string;
  app_user_week?: number | string;
  /** The user's successful calls in this app (platform.llm_spend_and_calls, 0007); absent before. */
  app_user_day_calls?: number | string;
  app_user_week_calls?: number | string;
  /** How much of the figures above is only reserved by calls in flight (platform.llm_spend_and_held, 0019). */
  held_app?: number | string;
  held_user?: number | string;
  held_app_user?: number | string;
  held_app_user_calls?: number | string;
  /** When the last of those reservations expires; null when there are none. */
  held_until?: string | null;
}

/** The cap columns of platform.llm_apps. */
export interface Limits {
  cap_day_usd: number | string;
  cap_week_usd: number | string;
  cap_month_usd: number | string;
  cap_user_day_usd: number | string;
  /** Optional per-app caps for one user (0006); null or absent means no such cap. */
  cap_app_user_day_usd?: number | string | null;
  cap_app_user_week_usd?: number | string | null;
  /** Optional per-app caps for one user counted in successful calls (0007); null or absent means none. */
  cap_app_user_day_calls?: number | string | null;
  cap_app_user_week_calls?: number | string | null;
}

export type Decision =
  | { allowed: true }
  | {
      allowed: false;
      scope: Scope;
      spent: number;
      cap: number;
      /** When the window ends, or, if only calls in flight fill the cap, when the last of them must have ended. */
      resets_at: string;
      /** The cap is reached only with calls still in flight counted. */
      in_flight: boolean;
    };

export type Refusal = Extract<Decision, { allowed: false }>;

/** A missing or unparsable amount counts as 0 (a 0 cap blocks every call). */
export function amount(v: number | string | null | undefined): number {
  const x = typeof v === 'string' ? Number(v) : v;
  return typeof x === 'number' && Number.isFinite(x) ? x : 0;
}

export function nextUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

/** Next Monday 00:00 UTC (ISO weeks start on Monday). */
export function nextUtcWeek(now: Date): Date {
  const dow = now.getUTCDay(); // 0 Sunday .. 6 Saturday
  const daysToMonday = dow === 0 ? 1 : 8 - dow;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysToMonday));
}

export function nextUtcMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export function resetsAt(scope: Scope, now: Date): string {
  switch (scope) {
    case 'app-week':
    case 'app-user-week':
    case 'app-user-week-calls':
      return nextUtcWeek(now).toISOString();
    case 'app-month':
      return nextUtcMonth(now).toISOString();
    default:
      return nextUtcDay(now).toISOString();
  }
}

/** An optional cap: null, undefined or '' is no cap; anything else is read like a required one. */
function optionalCap(v: number | string | null | undefined): number | null {
  return v === null || v === undefined || v === '' ? null : amount(v);
}

const APP_SCOPES: ReadonlySet<Scope> = new Set(['app-month', 'app-week', 'app-day']);
const CALL_SCOPES: ReadonlySet<Scope> = new Set(['app-user-week-calls', 'app-user-day-calls']);

interface Check {
  scope: Scope;
  /** The spend or the call count, calls in flight included. */
  spent: number;
  /** null means the app has no such cap. */
  cap: number | null;
  /** The part of `spent` that calls in flight hold. */
  held: number;
}

/** Every check, in the order decide() (and platform.llm_reserve) applies them. */
function checks(spend: Spend, limits: Limits): Check[] {
  const app = amount(spend.held_app);
  const appUser = amount(spend.held_app_user);
  const calls = amount(spend.held_app_user_calls);
  return [
    { scope: 'app-month', spent: amount(spend.app_month), cap: amount(limits.cap_month_usd), held: app },
    { scope: 'app-week', spent: amount(spend.app_week), cap: amount(limits.cap_week_usd), held: app },
    { scope: 'app-day', spent: amount(spend.app_day), cap: amount(limits.cap_day_usd), held: app },
    { scope: 'app-user-week-calls', spent: amount(spend.app_user_week_calls), cap: optionalCap(limits.cap_app_user_week_calls), held: calls },
    { scope: 'app-user-week', spent: amount(spend.app_user_week), cap: optionalCap(limits.cap_app_user_week_usd), held: appUser },
    { scope: 'app-user-day-calls', spent: amount(spend.app_user_day_calls), cap: optionalCap(limits.cap_app_user_day_calls), held: calls },
    { scope: 'app-user-day', spent: amount(spend.app_user_day), cap: optionalCap(limits.cap_app_user_day_usd), held: appUser },
    { scope: 'user-day', spent: amount(spend.user_day), cap: amount(limits.cap_user_day_usd), held: amount(spend.held_user) },
  ];
}

function refused(c: Check, spend: Spend, now: Date): Refusal {
  const cap = c.cap ?? 0;
  const until = Date.parse(spend.held_until ?? '');
  // Micro-dollars, as the ledger: a float remainder must not turn a full cap into one held by a call in flight.
  const in_flight = Number.isFinite(until) && Math.round((c.spent - c.held) * 1e6) < Math.round(cap * 1e6);
  return { allowed: false, scope: c.scope, spent: c.spent, cap, resets_at: in_flight ? new Date(until).toISOString() : resetsAt(c.scope, now), in_flight };
}

/** The refusal platform.llm_reserve decided on, from its scope and its sums. */
export function refusal(scope: Scope, spend: Spend, limits: Limits, now: Date = new Date()): Refusal {
  const c = checks(spend, limits).find((x) => x.scope === scope);
  return refused(c ?? { scope, spent: 0, cap: 0, held: 0 }, spend, now);
}

/**
 * A call is refused once the spend (or the call count) has reached the cap
 * (spent >= cap). The widest app window is checked first so the message
 * names the scope that will take longest to clear; then the user's caps in
 * this app (week, day; calls before dollars), if the app has them; the
 * per-user cap across all apps comes last.
 */
export function decide(spend: Spend, limits: Limits, now: Date = new Date()): Decision {
  for (const c of checks(spend, limits)) {
    if (c.cap !== null && c.spent >= c.cap) return refused(c, spend, now);
  }
  return { allowed: true };
}

/** One of the signed-in person's own limits, as the check mode reports it. */
export interface PersonLimit {
  scope: Scope;
  unit: 'calls' | 'usd';
  used: number;
  cap: number;
  resets_at: string;
}

/** How a call is paid: within the free allowance, with one of the person's credits, or not at all. */
export type Funding = 'free' | 'credit' | 'refuse';

/**
 * Credits (shared/0008) pay for a call only once the free allowance is used
 * up, that is when decide() refuses on one of the person's own scopes. The
 * app's own caps are the ceiling: a credit never gets past them.
 */
export function funding(decision: Decision, credits: number): Funding {
  if (decision.allowed) return 'free';
  if (APP_SCOPES.has(decision.scope)) return 'refuse';
  return credits > 0 ? 'credit' : 'refuse';
}

/**
 * The gateway's check mode ({app, check: true}): what the next call would get,
 * without a model call. Calls in flight count as in llm_reserve: `used` holds
 * their reservations, and `calls_left` leaves them out.
 */
export interface Allowance {
  /** The next call goes through, free or with a credit. */
  allowed: boolean;
  /** The next call would spend a credit (the free allowance is used up). */
  uses_credit: boolean;
  /** The scope that refuses free calls (an app scope refuses credits too); null while free calls are left. */
  scope: Scope | null;
  resets_at: string | null;
  /** False when one of the app's own caps (day, week, month) is reached. App totals are not shown. */
  app_open: boolean;
  /** The person's caps in this app and across apps; only those the app sets. */
  limits: PersonLimit[];
  /** Free calls left before a calls cap refuses: 0 when free calls are refused; null when the app counts no calls. */
  calls_left: number | null;
  /** The person's credits in this app (shared/0008). */
  credits: number;
  /** The person is a HintWise admin (may grant credits). */
  admin: boolean;
}

export function allowance(
  spend: Spend,
  limits: Limits,
  now: Date = new Date(),
  person: { credits?: number; admin?: boolean } = {},
): Allowance {
  const all = checks(spend, limits);
  const decision = decide(spend, limits, now);
  const credits = Math.max(0, Math.floor(amount(person.credits)));
  const admin = person.admin === true;
  const paid = funding(decision, credits);
  const app_open = all.every(({ scope, spent, cap }) => !APP_SCOPES.has(scope) || cap === null || spent < cap);
  const own: PersonLimit[] = all
    .filter(({ scope, cap }) => !APP_SCOPES.has(scope) && cap !== null)
    .map(({ scope, spent: used, cap }) => ({
      scope,
      unit: CALL_SCOPES.has(scope) ? 'calls' : 'usd',
      used,
      cap: cap as number,
      resets_at: resetsAt(scope, now),
    }));
  const callLimits = own.filter((l) => l.unit === 'calls');
  const calls_left = callLimits.length === 0
    ? null
    : decision.allowed
      ? Math.max(0, Math.min(...callLimits.map((l) => Math.ceil(l.cap - l.used))))
      : 0;
  const base = { app_open, limits: own, calls_left, credits, admin };
  return decision.allowed
    ? { allowed: true, uses_credit: false, scope: null, resets_at: null, ...base }
    : { allowed: paid === 'credit', uses_credit: paid === 'credit', scope: decision.scope, resets_at: decision.resets_at, ...base };
}
