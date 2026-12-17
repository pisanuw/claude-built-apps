import { describe, expect, it } from 'vitest';
import { naturalLanguageToCron } from '../src/core/nl.js';

const cron = (text: string): string | null => naturalLanguageToCron(text)?.cron ?? null;

describe('naturalLanguageToCron', () => {
  it('handles the flagship example', () => {
    expect(cron('every weekday at 4:15am')).toBe('15 4 * * 1-5');
  });

  it('handles minute and hour intervals', () => {
    expect(cron('every 5 minutes')).toBe('*/5 * * * *');
    expect(cron('every minute')).toBe('* * * * *');
    expect(cron('every 2 hours')).toBe('0 */2 * * *');
    expect(cron('hourly')).toBe('0 * * * *');
  });

  it('handles times of day in several forms', () => {
    expect(cron('daily at 9am')).toBe('0 9 * * *');
    expect(cron('every day at 16:30')).toBe('30 16 * * *');
    expect(cron('at noon')).toBe('0 12 * * *');
    expect(cron('at midnight')).toBe('0 0 * * *');
    expect(cron('every day at 6am and 6pm')).toBe('0 6,18 * * *');
    expect(cron('at 12pm')).toBe('0 12 * * *');
    expect(cron('at 12am')).toBe('0 0 * * *');
  });

  it('handles weekdays, weekends, and named days', () => {
    expect(cron('weekdays at 8am')).toBe('0 8 * * 1-5');
    expect(cron('weekends at noon')).toBe('0 12 * * 0,6');
    expect(cron('every monday and friday at 9:30pm')).toBe('30 21 * * 1,5');
    expect(cron('on tuesdays')).toBe('0 0 * * 2');
  });

  it('handles day-of-month and month phrases', () => {
    expect(cron('at midnight on the first of each month')).toBe('0 0 1 * *');
    expect(cron('on the 15th at 6am')).toBe('0 6 15 * *');
    expect(cron('monthly')).toBe('0 0 1 * *');
    expect(cron('every quarter')).toBe('0 0 1 1,4,7,10 *');
    expect(cron('yearly')).toBe('0 0 1 1 *');
    expect(cron('every day in january at 8am')).toBe('0 8 * 1 *');
  });

  it('notes assumptions it makes', () => {
    const r = naturalLanguageToCron('weekly');
    expect(r?.cron).toBe('0 0 * * 1');
    expect(r?.notes.join(' ')).toMatch(/Monday/);
    expect(r?.notes.join(' ')).toMatch(/00:00/);
  });

  it('handles "every other day" with a month-boundary note', () => {
    const r = naturalLanguageToCron('every other day at 7am');
    expect(r?.cron).toBe('0 7 */2 * *');
    expect(r?.notes.join(' ')).toMatch(/month boundary/);
  });

  it('is honest about what cron cannot express', () => {
    expect(naturalLanguageToCron('every 2 weeks')).toBeNull();
    expect(naturalLanguageToCron('on the last day of the month')).toBeNull();
  });

  describe('ordinal weekdays ("last Friday of the month")', () => {
    // Cron ORs day-of-month with day-of-week, so it cannot say "the last
    // Friday"; the converter must hand back an RRULE, never a cron.
    const rrule = (text: string): string | null => naturalLanguageToCron(text)?.rrule ?? null;

    it('converts "last friday of every month at 5pm" to an RRULE, not cron', () => {
      const r = naturalLanguageToCron('last friday of every month at 5pm');
      expect(r?.cron).toBeNull();
      expect(r?.rrule).toBe('FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=17;BYMINUTE=0');
      expect(r?.notes.join(' ')).toMatch(/cron cannot express "the last Friday of the month"/);
      expect(r?.notes.join(' ')).not.toMatch(/1st of the month/);
    });

    it('handles the sibling phrasings', () => {
      expect(rrule('last monday of the month')).toBe('FREQ=MONTHLY;BYDAY=-1MO;BYHOUR=0;BYMINUTE=0');
      expect(rrule('first friday of every month at 9am')).toBe('FREQ=MONTHLY;BYDAY=1FR;BYHOUR=9;BYMINUTE=0');
      expect(rrule('second tuesday of each month')).toBe('FREQ=MONTHLY;BYDAY=2TU;BYHOUR=0;BYMINUTE=0');
      expect(rrule('on the 3rd wednesday at 14:30')).toBe('FREQ=MONTHLY;BYDAY=3WE;BYHOUR=14;BYMINUTE=30');
      expect(rrule('second-to-last thursday of the month')).toBe('FREQ=MONTHLY;BYDAY=-2TH;BYHOUR=0;BYMINUTE=0');
      expect(rrule('first monday and last friday of the month at 8am')).toBe(
        'FREQ=MONTHLY;BYDAY=1MO,-1FR;BYHOUR=8;BYMINUTE=0',
      );
      expect(naturalLanguageToCron('last monday of the month')?.notes.join(' ')).toMatch(/00:00/);
    });

    it('carries months and month intervals into the RRULE', () => {
      expect(rrule('last friday of december at 5pm')).toBe('FREQ=MONTHLY;BYDAY=-1FR;BYMONTH=12;BYHOUR=17;BYMINUTE=0');
      expect(rrule('first monday of every quarter')).toBe('FREQ=MONTHLY;BYDAY=1MO;BYMONTH=1,4,7,10;BYHOUR=0;BYMINUTE=0');
      const r = naturalLanguageToCron('first monday of every other month at 9am');
      expect(r?.rrule).toBe('FREQ=MONTHLY;INTERVAL=2;BYDAY=1MO;BYHOUR=9;BYMINUTE=0');
      expect(r?.notes.join(' ')).toMatch(/preview window/);
      expect(naturalLanguageToCron('last friday at 9:15am and 5pm')?.notes.join(' ')).toMatch(/different minutes/);
    });

    it('refuses combinations it cannot express exactly', () => {
      expect(naturalLanguageToCron('last friday and the 15th of the month')).toBeNull();
      expect(naturalLanguageToCron('last friday of the month and every monday')).toBeNull();
      expect(naturalLanguageToCron('every 10 minutes on the last friday')).toBeNull();
      expect(naturalLanguageToCron('last friday of every year')).toBeNull();
      // "the last weekday" needs BYSETPOS, which is not supported; it must
      // not degrade to "every weekday".
      expect(naturalLanguageToCron('last weekday of the month')).toBeNull();
      expect(naturalLanguageToCron('first business day of the month at 9am')).toBeNull();
    });

    it('leaves plain weekday and first-of-month phrases on cron', () => {
      expect(naturalLanguageToCron('every friday at 5pm')).toEqual({ cron: '0 17 * * 5', rrule: null, notes: [] });
      expect(cron('at midnight on the first of each month')).toBe('0 0 1 * *');
      expect(cron('first day of every month at 9am')).toBe('0 9 1 * *');
    });
  });

  it('returns null for input with no schedule signal', () => {
    expect(naturalLanguageToCron('hello world')).toBeNull();
    expect(naturalLanguageToCron('')).toBeNull();
    expect(naturalLanguageToCron('the quick brown fox')).toBeNull();
  });

  describe('words that used to be dropped', () => {
    const rrule = (text: string): string | null => naturalLanguageToCron(text)?.rrule ?? null;

    it('keeps "other" in "every other tuesday": an RRULE, with a note, never every Tuesday', () => {
      const r = naturalLanguageToCron('every other tuesday at 3pm');
      expect(r?.cron).toBeNull();
      expect(r?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;BYHOUR=15;BYMINUTE=0');
      expect(r?.notes.join(' ')).toMatch(/cron cannot express "every other Tuesday": it has no way to count weeks/);
      expect(r?.notes.join(' ')).toMatch(/different week/);
      expect(rrule('every other monday and friday')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;BYHOUR=0;BYMINUTE=0');
      expect(rrule('every other week on friday at 9am')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;BYHOUR=9;BYMINUTE=0');
      expect(rrule('every 3 weeks on monday and thursday at 9:30am')).toBe('FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH;BYHOUR=9;BYMINUTE=30');
      expect(rrule('every other tuesday in march')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;BYMONTH=3;BYHOUR=0;BYMINUTE=0');
      expect(naturalLanguageToCron('every 3 weeks on monday')?.notes.join(' ')).toMatch(/"every 3 weeks on Monday"/);
    });

    it('refuses "every other" phrases it cannot read one way', () => {
      // Alternate days, or alternate weeks? Refuse rather than guess.
      expect(naturalLanguageToCron('every other weekday')).toBeNull();
      expect(naturalLanguageToCron('every other weekend')).toBeNull();
      // No day named: still refused, as before.
      expect(naturalLanguageToCron('every 2 weeks')).toBeNull();
      expect(naturalLanguageToCron('every 2 weeks at 9am')).toBeNull();
      // A filter a weekly RRULE cannot combine with this way.
      expect(naturalLanguageToCron('every other tuesday on the 15th')).toBeNull();
      expect(naturalLanguageToCron('every 10 minutes every other tuesday')).toBeNull();
      expect(naturalLanguageToCron('every other last friday')).toBeNull();
    });

    it('keeps every day of the month in "the 1st and 15th"', () => {
      expect(cron('at noon on the 1st and 15th')).toBe('0 12 1,15 * *');
      expect(cron('on the 1st and 15th')).toBe('0 0 1,15 * *');
      expect(cron('1st and 15th of the month at 9am')).toBe('0 9 1,15 * *');
      expect(cron('on the 1st, 10th and 20th at 8am')).toBe('0 8 1,10,20 * *');
      expect(cron('on the 1st & the 15th at 6pm')).toBe('0 18 1,15 * *');
      expect(cron('the 4th of july')).toBe('0 0 4 7 *');
    });

    it('leaves ordinals that count something else alone', () => {
      expect(cron('on the 15th at 6am')).toBe('0 6 15 * *');
      expect(cron('on the 1st day of the month')).toBe('0 0 1 * *');
      expect(naturalLanguageToCron('every 2nd day')).toBeNull();
      expect(naturalLanguageToCron('the 3rd week')).toBeNull();
      expect(rrule('1st monday of the month at 10am')).toBe('FREQ=MONTHLY;BYDAY=1MO;BYHOUR=10;BYMINUTE=0');
      expect(naturalLanguageToCron('on the 32nd')).toBeNull();
    });
  });

  describe('months and ordinals no rule reads (review RCC.1-1, RCC.1-2)', () => {
    it('reads a month name before or after the day as both month and day', () => {
      expect(naturalLanguageToCron('dec 25th')?.cron).toBe('0 0 25 12 *');
      expect(naturalLanguageToCron('every year on july 4th')?.cron).toBe('0 0 4 7 *');
      expect(cron('july 4th')).toBe('0 0 4 7 *');
      expect(cron('on jan 1st')).toBe('0 0 1 1 *');
      expect(cron('feb 29th')).toBe('0 0 29 2 *');
      expect(cron('december 25th at 9am')).toBe('0 9 25 12 *');
      expect(cron('dec 25 at 9am')).toBe('0 9 25 12 *');
      expect(cron('4th july at noon')).toBe('0 12 4 7 *');
      expect(cron('march 15th and september 15th')).toBe('0 0 15 3,9 *');
      // The forms that were already right stay right.
      expect(cron('the 4th of july')).toBe('0 0 4 7 *');
      expect(cron('on the 25th of december')).toBe('0 0 25 12 *');
      expect(cron('on the 1st and 15th of march')).toBe('0 0 1,15 3 *');
      expect(cron('every day in january at 8am')).toBe('0 8 * 1 *');
    });

    it('refuses month and day pairs cron cannot say, and month names nothing read', () => {
      expect(naturalLanguageToCron('feb 30th')).toBeNull();
      // Cron would also fire on jan 4th and jul 1st.
      expect(naturalLanguageToCron('jan 1st and jul 4th')).toBeNull();
      expect(naturalLanguageToCron('every day except july')).toBeNull();
    });

    it('does not read a time, a year or a range as a day of the month (review RCC.2-1)', () => {
      // A time is taken out of the text once read, so its hour is not a day.
      expect(naturalLanguageToCron('every day in december 9 am')?.cron).toBe('0 9 * 12 *');
      expect(cron('every day in december 9:30am')).toBe('30 9 * 12 *');
      expect(cron('weekdays in june 8 am')).toBe('0 8 * 6 1-5');
      expect(cron('every monday in june 10 pm')).toBe('0 22 * 6 1');
      expect(cron('jan 1st 9 am')).toBe('0 9 1 1 *');
      // A year, a time no rule read, or a range of days: refused, not dropped.
      expect(naturalLanguageToCron('dec 25 2026')).toBeNull();
      expect(naturalLanguageToCron('on dec 25, 2026')).toBeNull();
      expect(naturalLanguageToCron('every day in january 2027')).toBeNull();
      expect(naturalLanguageToCron('every day in jan 23:00')).toBeNull();
      expect(naturalLanguageToCron('dec 24-26')).toBeNull();
      expect(naturalLanguageToCron('dec 24th to 26th')).toBeNull();
      expect(naturalLanguageToCron('jan 1st through jan 7th')).toBeNull();
      expect(naturalLanguageToCron('the 1st to the 7th')).toBeNull();
      // The nearest phrases that were already right.
      expect(cron('every day in december at 9 am')).toBe('0 9 * 12 *');
      expect(cron('dec 25 at 23:59')).toBe('59 23 25 12 *');
      expect(cron('on the 1st and 15th at 9am')).toBe('0 9 1,15 * *');
    });

    it('refuses an ordinal that counts something other than a day of the month', () => {
      expect(naturalLanguageToCron('every 2nd week on monday')).toBeNull();
      expect(naturalLanguageToCron('every 4th week on friday')).toBeNull();
      expect(naturalLanguageToCron('every 3rd month on the 1st')).toBeNull();
      expect(naturalLanguageToCron('every 2nd and 4th tuesday')).toBeNull();
      expect(naturalLanguageToCron('every hour at the 15th minute')).toBeNull();
      expect(naturalLanguageToCron('every 15th')).toBeNull();
      // The nearest phrases that are understood.
      expect(naturalLanguageToCron('every other week on monday')?.rrule).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=0;BYMINUTE=0');
      expect(naturalLanguageToCron('second tuesday of each month')?.rrule).toBe('FREQ=MONTHLY;BYDAY=2TU;BYHOUR=0;BYMINUTE=0');
      expect(cron('on the 15th at 6am')).toBe('0 6 15 * *');
    });
  });

  describe('numbers and words no rule reads after a date (review RCC.3-1)', () => {
    it('refuses a number left over after a month and day, rather than drop it', () => {
      expect(naturalLanguageToCron('dec 25 and 26')).toBeNull();
      expect(naturalLanguageToCron('dec 25, 26')).toBeNull();
      expect(naturalLanguageToCron('dec 25 9 p.m.')).toBeNull();
      expect(naturalLanguageToCron('9 p.m. on dec 25')).toBeNull();
      expect(naturalLanguageToCron('dec 25 21h')).toBeNull();
      expect(naturalLanguageToCron('dec 25 9h')).toBeNull();
      expect(naturalLanguageToCron("dec 25 9 o'clock")).toBeNull();
      expect(naturalLanguageToCron('dec 25 9')).toBeNull();
      expect(naturalLanguageToCron('dec 25 9am-5pm')).toBeNull();
      expect(naturalLanguageToCron('dec 25 for 30 minutes')).toBeNull();
      expect(naturalLanguageToCron('the 15th 21h')).toBeNull();
      expect(naturalLanguageToCron('at 9 and 17')).toBeNull();
      // The nearest phrases, already right, stay right.
      expect(cron('dec 25th and 26th')).toBe('0 0 25,26 12 *');
      expect(cron('dec 25 at 9pm')).toBe('0 21 25 12 *');
      expect(cron('dec 25 at 21:30')).toBe('30 21 25 12 *');
      expect(cron('every 15 minutes')).toBe('*/15 * * * *');
      expect(cron('every 3 days')).toBe('0 0 */3 * *');
    });

    it('refuses a part of the day with no clock time, a "week" nothing reads, and a range cut short', () => {
      expect(naturalLanguageToCron('dec 25 morning')).toBeNull();
      expect(naturalLanguageToCron('dec 25 evening')).toBeNull();
      expect(naturalLanguageToCron('dec 25 week')).toBeNull();
      expect(naturalLanguageToCron('the week of dec 25')).toBeNull();
      expect(naturalLanguageToCron('dec 25th-')).toBeNull();
      // The nearest phrases that are understood.
      expect(cron('every morning at 9am')).toBe('0 9 * * *');
      expect(cron('every night at 11pm')).toBe('0 23 * * *');
      expect(cron('every day of the week at 9am')).toBe('0 9 * * *');
      expect(cron('once a week')).toBe('0 0 * * 1');
      expect(cron('every week')).toBe('0 0 * * 1');
    });

    it('reads "9.30" as 9:30 and "12 noon" as noon', () => {
      expect(cron('dec 25 9.30pm')).toBe('30 21 25 12 *');
      expect(cron('dec 25 at 9.30pm')).toBe('30 21 25 12 *');
      expect(cron('at 9.30am every day')).toBe('30 9 * * *');
      expect(cron('every monday at 10.00')).toBe('0 10 * * 1');
      expect(cron('12 noon')).toBe('0 12 * * *');
      expect(cron('dec 25 12 noon')).toBe('0 12 25 12 *');
      expect(cron('every day at 12 midnight')).toBe('0 0 * * *');
    });
  });
});
