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
