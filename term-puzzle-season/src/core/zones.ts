/**
 * Times in the group's zone (SPEC section 4; S2-1's last point): a zone the browser's Intl does not know is shown in
 * UTC with the stored name beside it, never a RangeError.
 */
/**
 * Old IANA names some browsers list or answer as the device's zone, and their current names (SPEC AC-60, CR-2). A
 * fixed constant, never computed from the browser: Chromium's ICU lists the CLDR names ("Europe/Kiev", "Asia/Calcutta"),
 * other browsers the current ones. Every browser's Intl accepts both, and both name the same zone, so a stored old
 * name keeps working and is shown under its current name (D-47).
 */
export const zoneAliases: Readonly<Record<string, string>> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Europe/Uzhgorod': 'Europe/Kyiv',
  'Europe/Zaporozhye': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
};

/**
 * The current IANA name of a zone: the mapped name for an old one, any other name unchanged (AC-60). The map stays
 * fixed; the mapped name is used only where this browser knows it, so an engine whose zone data predates it keeps
 * the old name, which it does know (review R2.2-7).
 */
export function currentZoneName(name: string, known: (tz: string) => boolean = knownZoneCached): string {
  if (!Object.prototype.hasOwnProperty.call(zoneAliases, name)) return name;
  return known(zoneAliases[name]) ? zoneAliases[name] : name;
}

const knownCache = new Map<string, boolean>();
function knownZoneCached(tz: string): boolean {
  let k = knownCache.get(tz);
  if (k === undefined) {
    k = knownZone(tz);
    knownCache.set(tz, k);
  }
  return k;
}

/** Zone names in order, every one once (review R2.2-6: a mapped name goes to its own place in the list). */
export function sortedZones(names: readonly string[]): string[] {
  return [...new Set(names.map((n) => currentZoneName(n)))].sort();
}

/** Every zone the browser lists, once each, under its current name, with UTC (AC-6, AC-60). */
export function zoneList(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const list = typeof intl.supportedValuesOf === 'function' ? intl.supportedValuesOf('timeZone') : [];
  const out = sortedZones(list);
  return out.includes('UTC') ? out : [...out, 'UTC'];
}

/** The device's zone under its current name (AC-60: Chromium answers "Europe/Kiev" on a device set to Kyiv). */
export function browserZone(): string {
  try {
    return currentZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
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

export const TIME_NOT_SET = 'time not set';

/** "Mon 14 Dec, 09:00 (America/Los_Angeles)", or in UTC with the stored name when the zone is unknown here. */
export function formatInZone(iso: string, tz: string): string {
  // A stored time that cannot be read (infinity, through the Data API before 0002) is said, not thrown (TR-tps-9).
  if (Number.isNaN(Date.parse(iso))) return TIME_NOT_SET;
  const known = knownZone(tz);
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: known ? tz : 'UTC', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const text = `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute}`;
  const shown = currentZoneName(tz);
  return known ? `${text} (${shown})` : `${text} (UTC; the group's zone ${shown} is not known to this browser)`;
}

/** "Tue 15 Dec" in the zone (UTC when the zone is unknown here). */
export function formatDateInZone(iso: string, tz: string): string {
  if (Number.isNaN(Date.parse(iso))) return TIME_NOT_SET;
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
