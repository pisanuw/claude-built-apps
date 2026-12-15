/**
 * AC-20: buildSchedule's fixtures (a skipped hour, a repeated hour, daily and weekly across a change of the clocks), its
 * named errors, and the helpers the setup page uses to read and write local times in the group's zone.
 */
import { describe, expect, it } from 'vitest';
import { buildSchedule, localText, localToIso, offsetAt, offsetLabel, parseWall, validZone, wallToUtc } from '../src/core/schedule';

const opens = (r: ReturnType<typeof buildSchedule>) => (r.ok ? r.slots.map((s) => s.open_at.replace(':00.000Z', 'Z')) : r.error);

describe('AC-20: buildSchedule', () => {
  it('Los Angeles, daily from 2027-03-13 09:00, 3 puzzles: the clocks go forward on the 14th', () => {
    expect(opens(buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-03-13T09:00', cadence: 'daily', count: 3 }))).toEqual(['2027-03-13T17:00Z', '2027-03-14T16:00Z', '2027-03-15T16:00Z']);
  });

  it('Los Angeles, weekly from 2027-03-08 09:00, 2 puzzles', () => {
    expect(opens(buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-03-08T09:00', cadence: 'weekly', count: 2 }))).toEqual(['2027-03-08T17:00Z', '2027-03-15T16:00Z']);
  });

  it('Madrid, daily from 2027-03-27 02:30: 02:30 does not exist on the 28th and becomes 03:30 CEST', () => {
    expect(opens(buildSchedule({ tz: 'Europe/Madrid', firstOpen: '2027-03-27T02:30', cadence: 'daily', count: 2 }))).toEqual(['2027-03-27T01:30Z', '2027-03-28T01:30Z']);
    expect(localText('Europe/Madrid', '2027-03-28T01:30:00Z')).toBe('2027-03-28T03:30');
  });

  it('Los Angeles, daily from 2027-11-06 01:30: the second 01:30 of the 7th is ignored', () => {
    expect(opens(buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-11-06T01:30', cadence: 'daily', count: 2 }))).toEqual(['2027-11-06T08:30Z', '2027-11-07T08:30Z']);
  });

  it('each close is open plus windowHours as an absolute duration (24 daily and 168 weekly by default), also across a change of the clocks', () => {
    const daily = buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-03-13T09:00', cadence: 'daily', count: 2 });
    expect(daily.ok && daily.slots.map((s) => [s.open_at, s.close_at])).toEqual([
      ['2027-03-13T17:00:00.000Z', '2027-03-14T17:00:00.000Z'],
      ['2027-03-14T16:00:00.000Z', '2027-03-15T16:00:00.000Z'],
    ]);
    const weekly = buildSchedule({ tz: 'America/Los_Angeles', firstOpen: '2027-03-08T09:00', cadence: 'weekly', count: 1 });
    expect(weekly.ok && weekly.slots[0].close_at).toBe('2027-03-15T17:00:00.000Z');
    const custom = buildSchedule({ tz: 'UTC', firstOpen: '2027-01-31T23:00', cadence: 'daily', count: 2, windowHours: 3 });
    expect(custom.ok && custom.slots).toEqual([
      { open_at: '2027-01-31T23:00:00.000Z', close_at: '2027-02-01T02:00:00.000Z' },
      { open_at: '2027-02-01T23:00:00.000Z', close_at: '2027-02-02T02:00:00.000Z' },
    ]);
  });

  it('rolls over months and years, and makes 30 puzzles', () => {
    const r = buildSchedule({ tz: 'Asia/Kolkata', firstOpen: '2026-12-25T18:00', cadence: 'weekly', count: 30 });
    expect(r.ok && r.slots.length).toBe(30);
    expect(r.ok && r.slots[1].open_at).toBe('2027-01-01T12:30:00.000Z');
  });

  it('a bad zone, a count or window out of range, a bad cadence or a bad first opening is a named error', () => {
    const base = { tz: 'UTC', firstOpen: '2027-01-04T09:00', cadence: 'daily' as const, count: 3 };
    expect(buildSchedule({ ...base, tz: 'Mars/Olympus' })).toEqual({ ok: false, error: 'bad_zone' });
    expect(buildSchedule({ ...base, tz: '' })).toEqual({ ok: false, error: 'bad_zone' });
    expect(buildSchedule({ ...base, count: 0 })).toEqual({ ok: false, error: 'bad_count' });
    expect(buildSchedule({ ...base, count: 31 })).toEqual({ ok: false, error: 'bad_count' });
    expect(buildSchedule({ ...base, count: 2.5 })).toEqual({ ok: false, error: 'bad_count' });
    expect(buildSchedule({ ...base, count: 30 }).ok).toBe(true);
    expect(buildSchedule({ ...base, count: 1 }).ok).toBe(true);
    expect(buildSchedule({ ...base, windowHours: 0 })).toEqual({ ok: false, error: 'bad_window' });
    expect(buildSchedule({ ...base, windowHours: 721 })).toEqual({ ok: false, error: 'bad_window' });
    expect(buildSchedule({ ...base, windowHours: 720 }).ok).toBe(true);
    expect(buildSchedule({ ...base, windowHours: 1 }).ok).toBe(true);
    expect(buildSchedule({ ...base, cadence: 'monthly' as never })).toEqual({ ok: false, error: 'bad_cadence' });
    expect(buildSchedule({ ...base, firstOpen: '2027-02-30T09:00' })).toEqual({ ok: false, error: 'bad_first_open' });
    expect(buildSchedule({ ...base, firstOpen: 'tomorrow' })).toEqual({ ok: false, error: 'bad_first_open' });
  });
});

describe('local times in the group zone', () => {
  it('reads and writes datetime-local text, and checks zones', () => {
    expect(parseWall('2027-01-04T09:05')).toEqual({ year: 2027, month: 1, day: 4, hour: 9, minute: 5 });
    expect(parseWall('2027-01-04T09:05:30')).toEqual({ year: 2027, month: 1, day: 4, hour: 9, minute: 5 });
    expect(parseWall('2027-01-04T24:00')).toBeNull();
    expect(parseWall('2027-13-04T09:00')).toBeNull();
    expect(localToIso('America/Los_Angeles', '2027-01-04T09:00')).toBe('2027-01-04T17:00:00.000Z');
    expect(localToIso('America/Los_Angeles', 'nope')).toBeNull();
    expect(localToIso('Nowhere/Here', '2027-01-04T09:00')).toBeNull();
    expect(localText('America/Los_Angeles', '2027-01-04T17:00:00.000Z')).toBe('2027-01-04T09:00');
    expect(validZone('Europe/Madrid')).toBe(true);
    expect(validZone('x'.repeat(65))).toBe(false);
  });

  it('labels the offset on a day: UTC-8, UTC-7, UTC+5:30, UTC+0, UTC+5:45', () => {
    expect(offsetLabel('America/Los_Angeles', Date.parse('2027-01-04T17:00Z'))).toBe('UTC-8');
    expect(offsetLabel('America/Los_Angeles', Date.parse('2027-07-04T17:00Z'))).toBe('UTC-7');
    expect(offsetLabel('Asia/Kolkata', Date.parse('2027-01-04T17:00Z'))).toBe('UTC+5:30');
    expect(offsetLabel('UTC', 0)).toBe('UTC+0');
    expect(offsetLabel('Asia/Kathmandu', Date.parse('2027-01-04T17:00Z'))).toBe('UTC+5:45');
    expect(offsetAt('Europe/Madrid', Date.parse('2027-07-01T00:00Z'))).toBe(2 * 3_600_000);
  });

  it('a wall time in a gap moves forward by the gap; a repeated one takes the earlier instant', () => {
    expect(new Date(wallToUtc('America/Los_Angeles', { year: 2027, month: 3, day: 14, hour: 2, minute: 30 })).toISOString()).toBe('2027-03-14T10:30:00.000Z');
    expect(localText('America/Los_Angeles', '2027-03-14T10:30:00.000Z')).toBe('2027-03-14T03:30');
    expect(new Date(wallToUtc('Europe/Madrid', { year: 2027, month: 10, day: 31, hour: 2, minute: 30 })).toISOString()).toBe('2027-10-31T00:30:00.000Z');
  });
});
