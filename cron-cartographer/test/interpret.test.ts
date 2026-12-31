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

  describe('GitHub Actions schedules', () => {
    const snippet = (entries: string): string => `on:\n  schedule:\n${entries}`;

    it('runs a schedule with no timezone key in UTC', () => {
      const r = interpretInput(snippet("    - cron: '30 5 * * 1-5'"));
      expect(r.ok && r.scheduleZone).toBe('UTC');
      if (r.ok) expect(r.notes.join(' ')).toMatch(/No timezone key, so GitHub Actions runs this schedule in UTC/);
    });

    it("honours the entry's timezone key, with a note on daylight saving time", () => {
      const r = interpretInput(snippet("    - cron: '30 5 * * 1-5'\n      timezone: \"America/New_York\""));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.kind).toBe('github-actions');
        expect(r.scheduleZone).toBe('America/New_York');
        expect(r.notes.join(' ')).toMatch(/runs this schedule in America\/New_York, from its timezone key, with daylight saving time/);
        expect(r.notes.join(' ')).not.toMatch(/always run in UTC/);
      }
      const tokyo = interpretInput(snippet("    - cron: '0 9 * * *'\n      timezone: Asia/Tokyo"));
      expect(tokyo.ok && tokyo.scheduleZone).toBe('Asia/Tokyo');
      if (tokyo.ok) expect(tokyo.notes.join(' ')).not.toMatch(/daylight/);
    });

    it('refuses a timezone that is not an IANA name', () => {
      const r = interpretInput(snippet("    - cron: '0 9 * * *'\n      timezone: Mars/Olympus_Mons"));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error).toMatch(/Mars\/Olympus_Mons/);
        expect(r.hint).toMatch(/IANA/);
      }
    });

    it('warns that GitHub does not accept @ shortcuts', () => {
      const r = interpretInput(snippet('    - cron: "@daily"'));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.cron).toBe('0 0 * * *');
        expect(r.notes.join(' ')).toMatch(/GitHub Actions does not accept "@daily".*"0 0 \* \* \*"/);
      }
      const bad = interpretInput(snippet('    - cron: "@reboot"'));
      expect(bad.ok).toBe(false);
    });

    it('warns about schedules more often than every 5 minutes, and only those', () => {
      const every = interpretInput(snippet('    - cron: "* * * * *"'));
      expect(every.ok).toBe(true);
      if (every.ok) expect(every.notes.join(' ')).toMatch(/at most once every 5 minutes.*every minute/);
      const three = interpretInput(snippet('    - cron: "*/3 * * * *"'));
      if (three.ok) expect(three.notes.join(' ')).toMatch(/every 3 minutes/);
      const five = interpretInput(snippet('    - cron: "*/5 * * * *"'));
      expect(five.ok).toBe(true);
      if (five.ok) expect(five.notes.join(' ')).not.toMatch(/at most once/);
      // A plain cron line is not a GitHub snippet: no GitHub warnings.
      const plain = interpretInput('* * * * *');
      expect(plain.ok && plain.notes).toEqual([]);
      expect(plain.ok && plain.scheduleZone).toBeNull();
      const plainDaily = interpretInput('@daily');
      expect(plainDaily.ok && plainDaily.notes).toEqual([]);
    });

    it('checks every entry, naming the one at fault', () => {
      const r = interpretInput(snippet('    - cron: "0 6 * * *"\n    - cron: "@hourly"\n    - cron: "nonsense"'));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.cron).toBe('0 6 * * *');
        expect(r.notes.join(' ')).toMatch(/"@hourly" \(entry 2\)/);
        expect(r.notes.join(' ')).toMatch(/3 cron entries/);
      }
    });

    it('reports an unparseable first entry', () => {
      const r = interpretInput(snippet('    - cron: "61 * * * *"'));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.hint).toMatch(/five-field/);
    });

    it('refuses a snippet whose entries are all commented out or empty, whatever its comments say (review RCC.S1-1)', () => {
      for (const text of [
        "#- cron: '0 13 * * 1' # every monday at 9am ET",
        snippet("    # - cron: '0 13 * * 1-5'  # weekdays at 9am Eastern"),
        '# nightly at 2am\n#- cron: "0 7 * * *"',
        snippet("    # - cron: '0 5 * * *' # daily at 5am UTC\n    # - cron: '0 9 * * 1' # weekly"),
        snippet('    - cron:   # every monday at 9am'),
      ]) {
        const r = interpretInput(text);
        expect(r.ok, text).toBe(false);
        if (!r.ok) expect(r.error, text).toMatch(/no active cron entry/);
      }
    });

    it('still reads the live entry beside a commented-out one, and never its comment', () => {
      const r = interpretInput(snippet("    # - cron: '0 13 * * 1'  # every monday at 9am ET\n    - cron: '0 14 * * 2'  # daily at 5am"));
      expect(r.ok && r.cron).toBe('0 14 * * 2');
      expect(r.ok && r.kind).toBe('github-actions');
      // English with no cron key is read as before.
      const english = interpretInput('every monday at 9am');
      expect(english.ok && english.kind).toBe('natural-language');
    });
  });
});
