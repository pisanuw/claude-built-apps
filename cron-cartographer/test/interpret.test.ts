import { describe, expect, it } from 'vitest';
import { interpretInput } from '../src/core/interpret.js';
import { expandSchedule } from '../src/core/expand.js';

describe('interpretInput', () => {
  it('recognizes a plain cron expression', () => {
    const r = interpretInput('15 4 * * 1-5');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.kind).toBe('cron');
      expect(r.cron).toBe('15 4 * * 1-5');
      expect(r.description).toBe('At 04:15 on Monday through Friday');
    }
  });

  it('recognizes @shortcuts and RRULEs', () => {
    const daily = interpretInput('@daily');
    expect(daily.ok && daily.kind === 'cron').toBe(true);
    const rrule = interpretInput('FREQ=WEEKLY;BYDAY=MO,FR;BYHOUR=9');
    expect(rrule.ok).toBe(true);
    if (rrule.ok) {
      expect(rrule.kind).toBe('rrule');
      expect(rrule.cron).toBeNull();
      expect(rrule.description).toBe('Every week on Monday and Friday at 09:00');
    }
  });

  it('recognizes a pasted GitHub Actions snippet', () => {
    const r = interpretInput('on:\n  schedule:\n    - cron: "15 4 * * 1-5"\n    - cron: "0 0 * * 0"');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.kind).toBe('github-actions');
      expect(r.cron).toBe('15 4 * * 1-5');
      expect(r.notes.join(' ')).toMatch(/UTC/);
      expect(r.notes.join(' ')).toMatch(/2 cron entries/);
    }
  });

  it('falls back to natural language', () => {
    const r = interpretInput('every weekday at 4:15am');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.kind).toBe('natural-language');
      expect(r.cron).toBe('15 4 * * 1-5');
    }
  });

  it('turns "last friday of every month" into an exact RRULE schedule', () => {
    const r = interpretInput('last friday of every month at 5pm');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.kind).toBe('natural-language');
      expect(r.cron).toBeNull();
      expect(r.schedule.kind).toBe('rrule');
      expect(r.schedule.source).toBe('FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=17;BYMINUTE=0');
      expect(r.description).toBe('Every month on the last Friday at 17:00');
      expect(r.notes.join(' ')).toMatch(/cron cannot express/);
      // Fires only on the last Friday of each month, never on the 1st or
      // any other Friday (what the old "0 17 1 * 5" did).
      const out = expandSchedule(r.schedule, {
        scheduleZone: 'UTC',
        displayZone: 'UTC',
        horizonDays: 365,
        startMs: Date.UTC(2026, 0, 1),
      });
      expect(out.days.filter((d) => d.count > 0).map((d) => d.date)).toEqual([
        '2026-01-30', '2026-02-27', '2026-03-27', '2026-04-24', '2026-05-29', '2026-06-26',
        '2026-07-31', '2026-08-28', '2026-09-25', '2026-10-30', '2026-11-27', '2026-12-25',
      ]);
      expect(out.next[0].scheduleWall).toMatchObject({ hour: 17, minute: 0 });
    }
  });

  it('keeps the cron error for cron-shaped input', () => {
    const r = interpretInput('61 4 * * *');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/out of range/);
  });

  it('reports honest failure for unparseable input', () => {
    const empty = interpretInput('   ');
    expect(empty.ok).toBe(false);
    const gibberish = interpretInput('the quick brown fox');
    expect(gibberish.ok).toBe(false);
    if (!gibberish.ok) expect(gibberish.hint).toMatch(/every weekday/);
    const badRRule = interpretInput('FREQ=SECONDLY');
    expect(badRRule.ok).toBe(false);
    if (!badRRule.ok) expect(badRRule.error).toMatch(/RRULE/);
  });
});

describe('a comment beside a plain cron', () => {
  const kept: Array<[string, string]> = [
    ['0 13 * * 1 # every monday at 9am', '0 13 * * 1'],
    ['0 13 * * 1\t# every monday at 9am', '0 13 * * 1'],
    ['0 13 * * 1 #every monday at 9am', '0 13 * * 1'],
    ['0 13 * * 1 ## daily at 5am # at 6pm', '0 13 * * 1'],
    ['# every monday at 9am\n0 13 * * 1', '0 13 * * 1'],
    ['0 13 * * 1\n# every monday at 9am', '0 13 * * 1'],
    ['# weekly\n\n  # at 9am\n0 13 * * 1 # every monday at 9am\n', '0 13 * * 1'],
    ['# every monday at 9am\r\n0 13 * * 1 # at 9am\r\n', '0 13 * * 1'],
    ['# every monday at 9am\r0 13 * * 1', '0 13 * * 1'],
    ['\ufeff0 13 * * 1 # every monday at 9am', '0 13 * * 1'],
    ['\ufeff# every monday at 9am\n0 13 * * 1', '0 13 * * 1'],
    ['  0 13 * * 1   # every monday at 9am   ', '0 13 * * 1'],
    ["0 13 * * 1 # cron: '0 9 * * 1'", '0 13 * * 1'],
    ["# - cron: '0 9 * * 1'\n0 13 * * 1", '0 13 * * 1'],
    ['0 13 * * 1 # was FREQ=DAILY; FREQ=WEEKLY', '0 13 * * 1'],
    ["0 13 * * 1 # it's daily at 5am", '0 13 * * 1'],
    ['0 13 * * 1 # "daily at 5am', '0 13 * * 1'],
    ['0 9 * * MON # every tuesday at 5pm', '0 9 * * MON'],
    ['*/15 0-6,22 1,15 JAN-MAR FRI-MON # at noon', '*/15 0-6,22 1,15 JAN-MAR FRI-MON'],
    ['@hourly # at 9am', '0 * * * *'],
    ['@daily # at 9am', '0 0 * * *'],
    ['@midnight # at 9am', '0 0 * * *'],
    ['@weekly # every monday at 9am', '0 0 * * 0'],
    ['@monthly # the 15th at 9am', '0 0 1 * *'],
    ['@yearly # daily at 9am', '0 0 1 1 *'],
    ['@annually # daily at 9am', '0 0 1 1 *'],
  ];
  it.each(kept)('%j keeps the pasted cron', (text, cron) => {
    const r = interpretInput(text);
    expect(r).toMatchObject({ ok: true, kind: 'cron', cron, notes: [] });
  });

  it.each([
    '0 13 * * 1\n0 14 * * 2',
    '0 13 * * 1 # every monday at 9am\n0 14 * * 2 # every tuesday at 9am',
    '0 9 * * MON\n0 5 * * 2',
    '0 9 * * MON # last friday of the month at 5pm\r\n\r\n0 5 * * 2',
    "0 13 * * 1 # cron: '0 9 * * 1'\n0 14 * * 2",
    '@daily # at 9am\n@weekly',
  ])('%j is refused as two crons', (text) => {
    expect(interpretInput(text)).toMatchObject({ ok: false, error: expect.stringMatching(/^2 cron expressions/) });
  });

  // Not a plain cron with a comment, so the text is read whole.
  it.each([
    ['every monday at 9am #1 priority', '0 9 * * 1'],
    ['every 5 minutes', '*/5 * * * *'],
    ['at 9 on mondays # note', '0 9 * * 1'],
    ['# every monday at 9am', '0 9 * * 1'],
    // A cron, then English that is not a comment.
    ['0 13 * * 1 every monday at 9am', '0 9 * * 1'],
    ['0 13 * * 1\nevery monday at 9am', '0 9 * * 1'],
    ["- cron: '0 13 * * 1' # every monday at 9am", '0 13 * * 1'],
  ])('%j is read as before', (text, cron) => {
    expect(interpretInput(text)).toMatchObject({ ok: true, cron });
  });

  it.each(['0 9 * * MON#1', '"0 13 * * 1 # note"', '0 0 13 * * 1 # note', '0 13 ? * 1 # note', '61 4 * * * # note'])(
    '%j is not a plain cron with a comment, and stays refused',
    (text) => {
      const r = interpretInput(text);
      expect(r.ok && r.kind === 'cron').toBe(false);
    },
  );

  it('answers quickly on one very long line', () => {
    const start = performance.now();
    for (const text of [' '.repeat(1e6), '#'.repeat(1e6), '0 9 * * 1 # '.repeat(17_000), `0 9 * * 1${' '.repeat(1e6)}# x`]) {
      interpretInput(text);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
