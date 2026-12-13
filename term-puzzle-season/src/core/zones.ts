/**
 * Times in the group's zone (SPEC section 4; S2-1's last point): a zone the browser's Intl does not know is shown in
 * UTC with the stored name beside it, never a RangeError.
 */
export function zoneList(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const list = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : [];
  return list.includes('UTC') ? list : [...list, 'UTC'];
}

export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function knownZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "Mon 14 Dec, 09:00 (America/Los_Angeles)", or in UTC with the stored name when the zone is unknown here. */
export function formatInZone(iso: string, tz: string): string {
  const known = knownZone(tz);
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: known ? tz : 'UTC', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const text = `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`;
  return known ? `${text} (${tz})` : `${text} (UTC; the group's zone ${tz} is not known to this browser)`;
}

/** "Tue 15 Dec" in the zone (UTC when the zone is unknown here). */
export function formatDateInZone(iso: string, tz: string): string {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: knownZone(tz) ? tz : 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

export interface Window {
  open_at: string;
  close_at: string;
}

export type PuzzlePhase = 'upcoming' | 'open' | 'closed';

/** Where a puzzle is at `now` by its stored times (the page's display only: the database's now() decides answers). */
export function phaseOf(p: Window, now: number): PuzzlePhase {
  if (now < Date.parse(p.open_at)) return 'upcoming';
  return now < Date.parse(p.close_at) ? 'open' : 'closed';
}

/** AC-23: "Opens Mon 14 Dec, 09:00 (zone)", "Open until Tue 15 Dec, 09:00 (zone)" or "Closed Tue 15 Dec". */
export function puzzleStateText(p: Window, tz: string, now: number): string {
  const phase = phaseOf(p, now);
  if (phase === 'upcoming') return `Opens ${formatInZone(p.open_at, tz)}`;
  if (phase === 'open') return `Open until ${formatInZone(p.close_at, tz)}`;
  return `Closed ${formatDateInZone(p.close_at, tz)}`;
}

/** AC-27: a season's state in words, from its puzzles' times. */
export function seasonStateText(puzzles: readonly Window[], tz: string, now: number): string {
  if (puzzles.length === 0) return 'No puzzles yet.';
  const first = puzzles.reduce((a, b) => (Date.parse(b.open_at) < Date.parse(a.open_at) ? b : a));
  const last = puzzles.reduce((a, b) => (Date.parse(b.close_at) > Date.parse(a.close_at) ? b : a));
  if (now < Date.parse(first.open_at)) return `Starts ${formatInZone(first.open_at, tz)}.`;
  if (now < Date.parse(last.close_at)) return `Running until ${formatInZone(last.close_at, tz)}.`;
  return `Ended ${formatDateInZone(last.close_at, tz)}.`;
}
