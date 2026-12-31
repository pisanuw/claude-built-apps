import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

  describe('words no rule reads after a month and day (review RCC.F1-1)', () => {
    it('refuses a word it cannot read, rather than answer midnight', () => {
      for (const phrase of [
        'dec 25 at nine', 'dec 25 nine', 'dec 25 nine pm', 'dec 25 at nine am', 'nine on dec 25',
        'jan 1st at midday', 'dec 25 midday', 'jan 1st at lunch', 'dec 25 lunchtime', 'dec 25 noonish',
        'dec 25 weeks', 'dec 25 a week', 'dec 25 fortnight', 'dec 25 month', 'dec 25 quarter',
        'dec 25 every leap year', 'dec 25 early', 'dec 25 late', 'dec 25 eve',
        'dec 25 twenty-six', 'dec 25 and twenty sixth', 'the day after dec 25', 'except dec 25',
        'dec 25 xyzzy', 'dec 25 à neuf',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });

    it('refuses allowed words in a phrase no rule reads, and a phrase cut short', () => {
      for (const phrase of [
        'dec 25 each hour', 'dec 25 each minute', 'dec 25 on the hour', 'dec 25 every min', 'dec 25 hour', 'dec 25 day',
        'once on dec 25', "dec 25 o'clock", 'dec 25 at', 'dec 25 @', 'dec 25 and', 'dec 25 or', 'dec 25 every', 'dec 25 &', 'dec 25 and,',
        'dec 25 at the 26th', 'dec 25 and each 26th', 'dec 25 dry run', 'dec 25 run',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });

    it('refuses a time or a day rule it would answer wrongly next to a date', () => {
      for (const phrase of [
        'every day in december 9 a.m.', 'dec 25 at 9 p.m.', 'dec 25 9am to 5pm', 'dec 25 at 9 tonight', 'dec 25 at 9am utc',
        'dec 25 at 9am except weekends', 'monday, dec 25th', 'dec 25 weekdays', 'weekly on dec 25th', 'every other day on dec 25th',
        'dec 25 every 2 days', 'dec 25 every month', 'feb 1st and 30th', 'jan 1st and jul 1st and 4th',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });

    it('keeps the nearest phrases it reads', () => {
      const right: Record<string, string> = {
        'dec 25 at 9am': '0 9 25 12 *',
        'dec 25th and 26th': '0 0 25,26 12 *',
        'dec 25 or 26th': '0 0 25,26 12 *',
        'dec 25 & 26th': '0 0 25,26 12 *',
        'dec 25, 26th': '0 0 25,26 12 *',
        'every year on dec 25 at 9am': '0 9 25 12 *',
        'dec 25 at 9am each year': '0 9 25 12 *',
        'once a year on dec 25': '0 0 25 12 *',
        'each dec 25, 9am': '0 9 25 12 *',
        'run on dec 25 at 9am': '0 9 25 12 *',
        'dec 25 9.30pm': '30 21 25 12 *',
        'july 4th at 9:30pm': '30 21 4 7 *',
        'dec 25 @ 9am': '0 9 25 12 *',
        'dec 25 at noon and midnight': '0 0,12 25 12 *',
        "dec 25 at 9 o'clock": '0 9 25 12 *',
        'dec 25 at 9am or 10am': '0 9,10 25 12 *',
        'dec 25 every 2 hours': '0 */2 25 12 *',
        'dec 25 every hour': '0 * 25 12 *',
        'hourly on dec 25': '0 * 25 12 *',
        'dec 25 every 30 min': '*/30 * 25 12 *',
        'dec 25 every minute': '* * 25 12 *',
        'feb 1st and 15th': '0 0 1,15 2 *',
      };
      for (const [phrase, want] of Object.entries(right)) expect(cron(phrase), phrase).toBe(want);
    });
  });

  describe('a day name and a time without "at" (review RCC.F1-2)', () => {
    it('keeps Saturday: the "at" inside "sat" is not the word "at"', () => {
      expect(cron('sat 10:00')).not.toBe('0 10 * * *');
      expect(cron('sat 10:00')).toBe('0 10 * * 6');
      expect(cron('sat at 10:00')).toBe('0 10 * * 6');
      expect(cron('sat 10am')).toBe('0 10 * * 6');
      expect(cron('sat 9:30')).toBe('30 9 * * 6');
      expect(cron('Sat 19:15')).toBe('15 19 * * 6');
      expect(cron('every sat 10:00')).toBe('0 10 * * 6');
      expect(cron('sun and sat 10:00')).toBe('0 10 * * 0,6');
      expect(cron('mon 10:00')).toBe('0 10 * * 1');
      // "9" alone could be a time or a date.
      expect(naturalLanguageToCron('sat 9')).toBeNull();
    });

    it('reads it only when nothing else is in the phrase', () => {
      for (const phrase of [
        'mon 9:30 in the evening', 'mon 10:00 p.m.', 'sat 10:00-12:00', 'sat 10:00 to 12:00', 'mon-fri 10:00',
        'last sat 10:00', 'every other sat 10:00', 'sat 10:00 except holidays', 'sat 24:00', 'dec 25 10:00',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });
  });

  describe('an "Nth" with no month beside it (review RCC.F2-1)', () => {
    it('is not a day of the month when a word next to it is not read', () => {
      for (const phrase of [
        // Read without their "Nth" before; a day of the month was wrong.
        'every monday at 9am for 2nd team', 'every monday at 9am for 5th graders', '3rd shift every day at 11pm',
        'send 2nd reminder every friday at 4pm', 'every sunday at 10am 1st service', 'every day at 9am on 5th avenue',
        '15th of the month at nine', '15th of each month at midday', '1st and 15th at nine', '10th working day of the month',
        '6th working day of each month', '1st day of the year', '1st of the year', '1st day of the week', '1st half of the month',
        '15th or next working day', 'my 21st birthday', 'friday 13th', '15th of the month at 9 p.m.', 'every day except 15th',
        // Words close to the ones that are read.
        '1st of each year', '1st of a year', '15th every year', '1st of each quarter', '1st of the quarter', '15th every 2 days',
        'each 2nd day of the month', '15th at 9am every 2 hours', '15th hourly every other month', '15th in march every 2 months',
        '1st of every month every year', '15th of', 'or 15th', '15th of 16th', '15th and jan 9',
        '1st in march and 15th in june', '1st at 9am and 15th at 5pm',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });

    it('is one when every word is read', () => {
      const right: Record<string, string> = {
        '1st and 15th of the month at 9am': '0 9 1,15 * *',
        '15th of every month at noon': '0 12 15 * *',
        '1st day of every month': '0 0 1 * *',
        '15th of month': '0 0 15 * *',
        'once a month on 15th': '0 0 15 * *',
        'first of the month and 15th': '0 0 1,15 * *',
        '15th of every other month': '0 0 15 */2 *',
        '1st day of every quarter at 9am': '0 9 1 1,4,7,10 *',
        '1st of every year': '0 0 1 1 *',
        '15th in march every year': '0 0 15 3 *',
        '1st and 15th in march and in june': '0 0 1,15 3,6 *',
        'every 2 hours on 15th': '0 */2 15 * *',
        '15th every minute': '* * 15 * *',
        'run on 15th at 9am and 5pm': '0 9,17 15 * *',
      };
      for (const [phrase, want] of Object.entries(right)) expect(cron(phrase), phrase).toBe(want);
    });
  });

  describe('"every N weeks" and words no rule reads (review RCC.F2-2)', () => {
    const rrule = (text: string): string | null => naturalLanguageToCron(text)?.rrule ?? null;

    it('refuses a word, a second schedule or a time it would drop', () => {
      for (const phrase of [
        'every 2 weeks on friday at nine', 'every 2 weeks on friday at midday', 'every other week on monday at lunchtime',
        'every 2 weeks on friday at 9 p.m.', 'every 2 weeks except monday', 'every 2 weeks monday to friday at 9am',
        'every 3 weeks on monday except holidays', 'every other friday at nine', 'every 2 weeks mon-fri', 'every 2 weeks and monday',
        'every 2 weeks on monday and every friday', 'every monday and every 2 weeks on friday', 'every other monday and every friday',
        'every 2 weeks on monday and weekends', 'every 2 weeks on monday at 9am and friday at 5pm',
        'every 2 weeks on monday at 9:30am and 5pm', 'every 2 weeks on monday every year', 'every 2 weeks starting monday',
      ]) expect(naturalLanguageToCron(phrase), phrase).toBeNull();
    });

    it('keeps the nearest phrases it reads', () => {
      const weeks = (n: number, days: string, h = 0, m = 0): string => `FREQ=WEEKLY;INTERVAL=${n};BYDAY=${days};BYHOUR=${h};BYMINUTE=${m}`;
      expect(rrule('every 2 weeks on friday at 9am')).toBe(weeks(2, 'FR', 9));
      expect(rrule('every 2 weeks at 9am on friday')).toBe(weeks(2, 'FR', 9));
      expect(rrule('at 9:30 fridays of every other week')).toBe(weeks(2, 'FR', 9, 30));
      expect(rrule('every 2 weeks on sat at 10:00')).toBe(weeks(2, 'SA', 10)); // the "at" in "sat"
      expect(rrule('every other sat at noon')).toBe(weeks(2, 'SA', 12));
      expect(rrule('once every 3 weeks on mon, wed, and fri')).toBe(weeks(3, 'MO,WE,FR'));
      expect(rrule('every 2 weeks on weekdays, 9am')).toBe(weeks(2, 'MO,TU,WE,TH,FR', 9));
      expect(rrule('every 2 weeks on friday at 6am, noon and 6pm')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;BYHOUR=6,12,18;BYMINUTE=0');
      expect(rrule('every 2 weeks on friday in march and in june')).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;BYMONTH=3,6;BYHOUR=0;BYMINUTE=0');
      expect(cron('every 1 week on monday')).toBe('0 0 * * 1');
    });
  });

  it('reads "sharp", and "a.m." or "p.m." where it only repeats the hour', () => {
    expect(cron('15th of the month at 8 a.m.')).toBe('0 8 15 * *');
    expect(cron('1st and 15th at 8am sharp')).toBe('0 8 1,15 * *');
    expect(cron('the 4th of july at 9:15 a.m. sharp')).toBe('15 9 4 7 *');
    expect(cron("dec 25 at 9 o'clock sharp")).toBe('0 9 25 12 *');
    expect(cron('the 4th of july at 12 p.m.')).toBe('0 12 4 7 *');
    // Where it would change the hour it is still not read.
    expect(naturalLanguageToCron('15th at 8 p.m.')).toBeNull();
    expect(naturalLanguageToCron('15th at 12 a.m.')).toBeNull();
    expect(naturalLanguageToCron('15th at 9 sharp pm')).toBeNull();
    expect(naturalLanguageToCron('every day at 12a.m.')).toBeNull(); // not noon
  });

  it('never joins the words around a time or a date it took out', () => {
    expect(naturalLanguageToCron('march at 9am 15th')).toBeNull();
    expect(naturalLanguageToCron('every other 9am tuesday')).toBeNull();
    expect(naturalLanguageToCron('the 1st at 9am to the 15th')).toBeNull(); // still a range
    expect(naturalLanguageToCron('dec 24th at 9am and dec 25th at 5pm')).toBeNull(); // four runs, not two
    expect(cron('dec 24th at 9am and dec 25th at 9am')).toBe('0 9 24,25 12 *');
    expect(naturalLanguageToCron('dec 25 at 9am every 2 hours')).toBeNull(); // the 9am would be dropped
  });

  it('answers the saved phrases as written down, or refuses them', () => {
    // Vitest runs in the package folder.
    const saved = JSON.parse(readFileSync(resolve('test/nl-phrases.json'), 'utf8')) as { reads: Record<string, string>; refuses: string[] };
    const wrong: string[] = [];
    const check = (phrase: string, want: string | null): void => {
      const r = naturalLanguageToCron(phrase);
      const got = r === null ? null : (r.cron ?? r.rrule);
      if (got !== want) wrong.push(`${phrase}: ${got}, not ${want}`);
    };
    for (const [phrase, want] of Object.entries(saved.reads)) check(phrase, want);
    for (const phrase of saved.refuses) check(phrase, null);
    expect(wrong).toEqual([]);
    expect(Object.keys(saved.reads).length + saved.refuses.length).toBeGreaterThan(3000);
  });

  it('answers long hostile phrases without backtracking', () => {
    // 10,000 characters each: a pattern that backtracks exponentially would
    // never finish, and the test's own limit would stop it.
    for (const unit of ['dec 25 ', 'dec 25th and ', 'dec 25 or ', 'and ', 'every ', 'every 1', ', ', 'tues, ', 'tues and ', '1st ', 'at 9 ', 'in march and ']) {
      const long = unit.repeat(Math.ceil(10_000 / unit.length));
      expect(naturalLanguageToCron(`dec 25 ${long}nine`), unit).toBeNull();
      expect(naturalLanguageToCron(`${long}nine 10:00`), unit).toBeNull();
      expect(naturalLanguageToCron(`1st ${long}nine`), unit).toBeNull();
      expect(naturalLanguageToCron(`every 2 weeks on friday ${long}nine`), unit).toBeNull();
    }
  }, 20_000);
});
