/**
 * Deterministic natural-language-to-cron conversion. A fixed set of
 * patterns replaces the Claude API call the original idea suggested, so
 * conversion is instant, offline, and reproducible; anything the rules do
 * not recognize gets an honest null instead of a guessed schedule.
 */

export interface NlResult {
  /** Five-field cron, or null when only an RRULE can say it exactly. */
  cron: string | null;
  /**
   * An RRULE for schedules cron cannot express, such as "the last Friday
   * of the month" (set exactly when `cron` is null).
   */
  rrule: string | null;
  /** Assumptions the converter made, e.g. "assumed midnight". */
  notes: string[];
}

const DOW: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const DOW_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const BYDAY_CODE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** "first" .. "fifth" and "last" as RRULE BYDAY ordinals. */
const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3,
  fourth: 4, '4th': 4, fifth: 5, '5th': 5, last: -1,
  'second to last': -2, 'next to last': -2, penultimate: -2,
};
const ORDINAL_WORDS: Record<number, string> = {
  1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', [-1]: 'last', [-2]: 'second-to-last',
};
const ORDINAL_RE_SRC = '(second[- ]to[- ]last|next[- ]to[- ]last|penultimate|first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)';

interface OrdinalWeekday {
  weekday: number;
  ordinal: number;
}

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};

/** The most days each month can have (February 29 in leap years). */
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * What may be left in a phrase once its month and day (and its clock times)
 * were read. Day names, "every day", "weekly" and "monthly" are not here: cron
 * would not AND them with the date, or they contradict it.
 */
const DATE_LEFTOVERS = new RegExp(
  [
    '\\bevery\\s+(?:\\d+|other)\\s*(?:minute|min|hour)s?\\b',
    '\\bevery (?:minute|hour)\\b|\\bhourly\\b',
    '\\b(?:once )?(?:every|each|a) year\\b|\\byearly\\b|\\bannually\\b',
    '\\bnoon\\b|\\bmidnight\\b',
    '\\b\\d{1,2}(?:st|nd|rd|th)\\b',
    '\\b(?:every|each)\\b(?!\\s+\\d)', // "every dec 25"
    '\\b(?:on|the|of|and|or)\\b|[,&]',
  ].join('|'),
  'g',
);

interface TimeOfDay {
  hour: number;
  minute: number;
}

function parseTimeToken(h: string, m: string | undefined, ampm: string | undefined): TimeOfDay | null {
  let hour = Number(h);
  const minute = m === undefined ? 0 : Number(m);
  if (minute > 59) return null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    if (ampm === 'pm' && hour !== 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return { hour, minute };
}

function compressList(values: number[]): string {
  return [...new Set(values)].sort((a, b) => a - b).join(',');
}

/**
 * Convert phrases like "every weekday at 4:15am" to a cron expression, or
 * to an RRULE for "the last Friday of the month"-style phrases, which cron
 * cannot express (it ORs day-of-month with day-of-week).
 */
export function naturalLanguageToCron(input: string): NlResult | null {
  // "9.30" is a time ("9:30") and "12 noon" is noon: read them so before
  // dots become spaces, or the minute (or the 12) would be left unread.
  let text = ` ${input
    .toLowerCase()
    .replace(/\b(\d{1,2})\.(\d{2})(?!\d)/g, '$1:$2')
    .replace(/\b12 (noon|midnight)\b/g, '$1')
    .replace(/[.!?]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
  if (text.trim().length === 0) return null;
  const whole = text.trim();
  // "sat 10:00": when the whole phrase is day names and one clock time, the
  // time is one even without "at". Anything more ("mon 9:30 in the evening")
  // is left alone, so a word that changes the time is never dropped.
  const dayNames = `(?:${Object.keys(DOW).join('|')})s?`;
  text = text.replace(
    new RegExp(`^( (?:(?:every|each|on) )?${dayNames}(?:(?:,|,? and| &) ${dayNames}){0,6},? )(\\d{1,2}:\\d{2} )$`),
    '$1at $2',
  );
  const notes: string[] = [];

  // --- ordinal weekdays ("the last friday") ------------------------------
  // "the last weekday" would need BYSETPOS; refuse rather than drop "last".
  if (new RegExp(`\\b${ORDINAL_RE_SRC}\\s+(?:week ?days?|business days?|working days?|weekend days?)\\b`).test(text)) {
    return null;
  }
  const ordinalDays: OrdinalWeekday[] = [];
  const ordRe = new RegExp(`\\b${ORDINAL_RE_SRC}\\s+(${Object.keys(DOW).join('|')})s?\\b`, 'g');
  text = text.replace(ordRe, (_m, ord: string, day: string) => {
    ordinalDays.push({ weekday: DOW[day], ordinal: ORDINALS[ord.replace(/-/g, ' ')] });
    return ' ';
  });

  // --- "every other tuesday" ----------------------------------------------
  // Cron has no week counter, so this becomes a WEEKLY RRULE with INTERVAL=2.
  // "Every other weekday" could mean alternate days or alternate weeks: refuse
  // it rather than guess (or silently drop "other").
  if (/\bevery other (?:week ?days?|business days?|working days?|weekend days?|weekends?)\b/.test(text)) {
    return null;
  }
  let everyOtherDay = false;
  text = text.replace(new RegExp(`\\bevery other (?=(?:${Object.keys(DOW).join('|')})s?\\b)`), () => {
    everyOtherDay = true;
    return 'every ';
  });

  // --- times of day -------------------------------------------------------
  const times: TimeOfDay[] = [];
  const timeRe = /(?:^|[\s@])(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=[\s,])|(?:\bat\s+)(\d{1,2})(?::(\d{2}))?(?=[\s,])/g;
  // Each time read is taken out of the text, so no later rule reads its hour
  // as a day ("every day in december 9 am" is not December 9th).
  text = text.replace(timeRe, (match, h1?: string, m1?: string, ap?: string, h2?: string, m2?: string) => {
    const t = h1 !== undefined ? parseTimeToken(h1, m1, ap) : parseTimeToken(h2 as string, m2, undefined);
    if (!t) return match;
    times.push(t);
    return ' ';
  });
  if (/\bnoon\b/.test(text)) times.push({ hour: 12, minute: 0 });
  if (/\bmidnight\b/.test(text)) times.push({ hour: 0, minute: 0 });

  // --- day-of-week --------------------------------------------------------
  const dows = new Set<number>();
  let sawWeekday = false;
  if (/\bweekdays?\b/.test(text) || /\bbusiness days?\b/.test(text)) {
    sawWeekday = true;
  }
  const sawWeekend = /\bweekends?\b/.test(text);
  for (const [name, num] of Object.entries(DOW)) {
    if (new RegExp(`\\b${name}s?\\b`).test(text)) dows.add(num);
  }

  // --- months and days of the month ----------------------------------------
  if (/\blast day\b/.test(text)) {
    return null; // cron has no "last day of month"; be honest about it
  }
  // A year or a range of days cannot be said by a recurring cron: refuse
  // rather than drop it ("dec 25 2026", "dec 24-26", "jan 1st to jan 7th").
  if (/\b\d{4}\b|\d:\d{2}/.test(text)) return null; // a year, or a time no rule read ("jan 23:00")
  if (/\d(?:st|nd|rd|th)?\s*(?:-|–|\bto\b|\bthrough\b|\bthru\b|\btill\b|\buntil\b)\s*(?:the\s+)?(?:[a-z]+\s+)?\d/.test(text)) return null;
  if (/\d(?:st|nd|rd|th)?\s*[-–]/.test(text)) return null; // a range cut short ("dec 25th-")
  const monthNames = Object.keys(MONTHS).join('|');
  const monthsSet = new Set<number>();
  const doms: number[] = [];
  // A month and a day together: "july 4th", "dec 25", "jan the 1st", "the 4th
  // of july", "4th july". Cron ANDs day-of-month with month, so several pairs
  // work only when they make a full grid ("march 15th and september 15th").
  const pairs: Array<[number, number]> = [];
  text = text.replace(
    new RegExp(`\\b(${monthNames})\\.?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b|\\b(\\d{1,2})(?:st|nd|rd|th)\\s+(?:of\\s+)?(${monthNames})\\b`, 'g'),
    (_m, monthA: string | undefined, dayA: string | undefined, dayB: string | undefined, monthB: string | undefined) => {
      pairs.push([MONTHS[(monthA ?? monthB) as string], Number(dayA ?? dayB)]);
      return ' ';
    },
  );
  for (const [month, day] of pairs) {
    if (day < 1 || day > DAYS_IN_MONTH[month - 1]) return null; // "feb 30th" never happens
    monthsSet.add(month);
    doms.push(day);
  }
  if (new Set(pairs.map(([m, d]) => `${m}/${d}`)).size !== monthsSet.size * new Set(doms).size) {
    return null; // "jan 1st and jul 4th" would also fire on jul 1st and jan 4th
  }
  // "in january", "during july", "of december".
  text = text.replace(new RegExp(`\\b(?:in|during|of)\\s+(${monthNames})\\b`, 'g'), (_m, name: string) => {
    monthsSet.add(MONTHS[name]);
    return ' ';
  });
  // A month name no rule above read would be dropped: refuse instead.
  if (new RegExp(`\\b(?:${monthNames})\\b`).test(text)) return null;

  if (/\bfirst (?:day )?of (?:the|each|every) month\b/.test(text)) doms.push(1);
  // "the 15th", "on the 1st and 15th", "the 1st, 10th and 20th": every "Nth"
  // left is a day of the month ("the 1st monday" was taken above). One that
  // counts something else ("every 2nd week", "every 3rd month", "the 15th
  // minute") is not understood: refuse rather than drop it.
  const nthRe = /\b(\d{1,2})(?:st|nd|rd|th)\b/g;
  let dm: RegExpExecArray | null;
  while ((dm = nthRe.exec(text)) !== null) {
    if (/\bevery\s+$/.test(text.slice(0, dm.index))) return null;
    if (/^\s+(?:minutes?|mins?|hours?|weeks?|months?|years?|quarters?)\b/.test(text.slice(dm.index + dm[0].length))) return null;
    const d = Number(dm[1]);
    if (d < 1 || d > 31) return null;
    // Next to a month and day it is a day of that month: refuse one the month
    // lacks ("feb 1st and 30th") or one of several months could own.
    if (pairs.length > 0 && !doms.includes(d) && [...monthsSet].some((m) => monthsSet.size > 1 || d > DAYS_IN_MONTH[m - 1])) return null;
    doms.push(d);
  }
  // A number that no rule above read would be dropped ("dec 25 and 26",
  // "dec 25 9 p.m.", "dec 25 21h"): refuse rather than guess.
  if (/\d/.test(text.replace(/\b\d{1,2}(?:st|nd|rd|th)\b/g, ' ').replace(/\bevery\s+\d+\s*(?:minute|min|hour|day|week|month)s?\b/g, ' '))) return null;
  // The same for a part of the day with no clock time ("dec 25 morning"
  // is not 00:00), and for a "week" no rule reads ("dec 25 week").
  if (times.length === 0 && /\b(?:morning|afternoon|evening|night|tonight|dawn|dusk|sunrise|sunset)s?\b/.test(text)) return null;
  if (/\bweek\b/.test(text) && !/\b(?:every|a|per|each|other|of the)\s+week\b/.test(text)) return null;

  // After a month and day, a word no rule reads would be dropped ("dec 25 at
  // nine", "jan 1st at midday", "dec 25 each hour"). List what may be left, not
  // what may not: phrases a rule reads, and joining words that change nothing.
  if (pairs.length > 0) {
    let left = text.replace(DATE_LEFTOVERS, ' ');
    if (times.length > 0) left = left.replace(/\bat\b|@|\bo['’]clock\b/g, ' ');
    if (/^run\b/.test(whole)) left = left.replace(/\brun\b/, ' '); // "run on dec 25"
    if (/\S/.test(left)) return null;
    if (/(?:\b(?:and|or|on|the|of|every|each)[\s,&]*|&)$/.test(whole)) return null; // cut short: "dec 25 and"
  }

  // --- quarters -----------------------------------------------------------
  if (/\bevery quarter\b|\bquarterly\b/.test(text)) {
    [1, 4, 7, 10].forEach((m) => monthsSet.add(m));
    if (doms.length === 0 && ordinalDays.length === 0) {
      doms.push(1);
      notes.push('quarterly runs on the 1st of Jan/Apr/Jul/Oct');
    }
  }

  // --- intervals ----------------------------------------------------------
  const every = /\bevery\s+(?:(\d+)|other)\s*(minute|min|hour|day|week|month)s?\b/.exec(text);
  const intervalN = every ? (every[1] !== undefined ? Number(every[1]) : 2) : null;
  const intervalUnit = every
    ? every[2].startsWith('min')
      ? 'minute'
      : every[2]
    : null;
  // Any other "every other" ("every other last friday") is not understood:
  // refuse rather than drop the word.
  if (/\bevery other\b/.test(text) && (every === null || !every[0].includes('other'))) return null;

  const hourly = /\bhourly\b|\bevery hour\b/.test(text);
  const daily = /\bdaily\b|\bevery day\b|\bonce a day\b/.test(text);
  const weekly = /\bweekly\b|\bevery week\b|\bonce a week\b/.test(text);
  const monthly = /\bmonthly\b|\bevery month\b|\bonce a month\b/.test(text);
  const yearly = /\byearly\b|\bannually\b|\bevery year\b|\bonce a year\b/.test(text);
  const everyMinute = /\bevery minute\b/.test(text) && intervalN === null;

  // --- assemble the five fields -------------------------------------------
  let minuteField: string | null = null;
  let hourField: string | null = null;
  let domField = doms.length > 0 ? compressList(doms) : '*';
  let monthField = monthsSet.size > 0 ? compressList([...monthsSet]) : '*';
  let dowField = '*';
  if (sawWeekday && dows.size === 0) dowField = '1-5';
  else if (sawWeekend && dows.size === 0) dowField = '0,6';
  else if (dows.size > 0) dowField = compressList([...dows]);

  if (times.length > 0) {
    const uniq = new Map<string, TimeOfDay>();
    for (const t of times) uniq.set(`${t.hour}:${t.minute}`, t);
    const list = [...uniq.values()];
    const minutes = new Set(list.map((t) => t.minute));
    if (minutes.size === 1) {
      minuteField = String(list[0].minute);
      hourField = compressList(list.map((t) => t.hour));
    } else if (list.length === 1) {
      minuteField = String(list[0].minute);
      hourField = String(list[0].hour);
    } else {
      // Mixed minutes across several times cannot be expressed in one cron.
      notes.push('multiple times with different minutes need separate cron entries; using the first');
      minuteField = String(list[0].minute);
      hourField = String(list[0].hour);
    }
  }

  if (ordinalDays.length > 0) {
    return ordinalWeekdayRRule(ordinalDays, {
      minuteField,
      hourField,
      months: [...monthsSet],
      monthInterval: intervalUnit === 'month' ? (intervalN as number) : 1,
      // Anything else would need a day filter RRULE cannot combine exactly.
      conflict:
        everyOtherDay ||
        doms.length > 0 ||
        dows.size > 0 ||
        sawWeekday ||
        sawWeekend ||
        (intervalN !== null && intervalUnit !== 'month') ||
        hourly ||
        everyMinute ||
        (yearly && monthsSet.size === 0),
      notes,
    });
  }

  const weekInterval = everyOtherDay ? 2 : intervalN !== null && intervalUnit === 'week' ? intervalN : 1;
  if (weekInterval > 1) {
    const days = dows.size > 0 ? [...dows] : sawWeekday ? [1, 2, 3, 4, 5] : sawWeekend ? [0, 6] : [];
    // With no day named ("every 2 weeks"), or with a filter a weekly RRULE
    // cannot combine with, refuse rather than guess.
    const conflict =
      days.length === 0 ||
      doms.length > 0 ||
      hourly ||
      everyMinute ||
      (intervalN !== null && intervalUnit !== 'week');
    if (conflict) return null;
    return weeklyIntervalRRule(weekInterval, days, { minuteField, hourField, months: [...monthsSet], notes });
  }

  if (intervalN !== null && intervalUnit === 'minute') {
    minuteField = intervalN === 1 ? '*' : `*/${intervalN}`;
    hourField = hourField ?? '*';
  } else if (everyMinute) {
    minuteField = '*';
    hourField = hourField ?? '*';
  } else if (intervalN !== null && intervalUnit === 'hour') {
    minuteField = minuteField ?? '0';
    hourField = intervalN === 1 ? '*' : `*/${intervalN}`;
  } else if (hourly) {
    minuteField = minuteField ?? '0';
    hourField = '*';
  } else if (intervalN !== null && intervalUnit === 'day') {
    if (intervalN > 1) {
      domField = `*/${intervalN}`;
      notes.push(`"every ${intervalN} days" becomes day-of-month */${intervalN}, which resets at each month boundary`);
    }
  } else if (intervalN !== null && intervalUnit === 'week') {
    if (dowField === '*') {
      dowField = '1';
      notes.push('assumed Monday for the weekly run');
    }
  } else if (intervalN !== null && intervalUnit === 'month') {
    if (intervalN > 1) {
      monthField = `*/${intervalN}`;
    }
    if (domField === '*') {
      domField = '1';
      notes.push('assumed the 1st of the month');
    }
  } else if (weekly && dowField === '*') {
    dowField = '1';
    notes.push('assumed Monday for the weekly run');
  } else if (monthly && domField === '*') {
    domField = '1';
    notes.push('assumed the 1st of the month');
  } else if (yearly) {
    if (monthField === '*') {
      monthField = '1';
      notes.push('assumed January 1st for the yearly run');
    }
    if (domField === '*') domField = '1';
  }

  const anySignal =
    times.length > 0 ||
    dows.size > 0 ||
    sawWeekday ||
    sawWeekend ||
    doms.length > 0 ||
    monthsSet.size > 0 ||
    intervalN !== null ||
    hourly || daily || weekly || monthly || yearly || everyMinute;
  if (!anySignal) return null;

  if (minuteField === null || hourField === null) {
    // A date-ish schedule with no time of day: assume midnight, say so.
    minuteField = minuteField ?? '0';
    hourField = hourField ?? '0';
    if (times.length === 0 && !hourly && !everyMinute) {
      notes.push('no time of day given; assumed 00:00');
    }
  }

  return { cron: `${minuteField} ${hourField} ${domField} ${monthField} ${dowField}`, rrule: null, notes };
}

interface OrdinalContext {
  minuteField: string | null;
  hourField: string | null;
  months: number[];
  monthInterval: number;
  conflict: boolean;
  notes: string[];
}

/** Build the MONTHLY RRULE for "the last Friday"-style phrases. */
function ordinalWeekdayRRule(days: OrdinalWeekday[], ctx: OrdinalContext): NlResult | null {
  if (ctx.conflict) return null;
  const notes = ctx.notes;
  const parts = ['FREQ=MONTHLY'];
  if (ctx.monthInterval > 1) {
    parts.push(`INTERVAL=${ctx.monthInterval}`);
    notes.push(`every ${ctx.monthInterval} months counts from the start of the preview window (no DTSTART)`);
  }
  parts.push(`BYDAY=${days.map((d) => `${d.ordinal}${BYDAY_CODE[d.weekday]}`).join(',')}`);
  if (ctx.months.length > 0) parts.push(`BYMONTH=${compressList(ctx.months)}`);
  if (ctx.minuteField === null || ctx.hourField === null) {
    notes.push('no time of day given; assumed 00:00');
  }
  parts.push(`BYHOUR=${ctx.hourField ?? '0'}`, `BYMINUTE=${ctx.minuteField ?? '0'}`);
  const phrase = days.map((d) => `the ${ORDINAL_WORDS[d.ordinal]} ${DOW_FULL[d.weekday]}`).join(' and ');
  const quartz =
    days.length === 1 && days[0].ordinal !== -2
      ? `; Quartz-style cron writes it as ${days[0].weekday}${days[0].ordinal === -1 ? 'L' : `#${days[0].ordinal}`}`
      : '';
  notes.push(
    `standard cron cannot express "${phrase} of the month": with both day-of-month and day-of-week set it fires on either, so this is an RRULE instead${quartz}`,
  );
  return { cron: null, rrule: parts.join(';'), notes };
}

/** Build the WEEKLY RRULE for "every other Tuesday"-style phrases. */
function weeklyIntervalRRule(
  interval: number,
  days: number[],
  ctx: Pick<OrdinalContext, 'minuteField' | 'hourField' | 'months' | 'notes'>,
): NlResult {
  const notes = ctx.notes;
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  const parts = ['FREQ=WEEKLY', `INTERVAL=${interval}`, `BYDAY=${sorted.map((d) => BYDAY_CODE[d]).join(',')}`];
  if (ctx.months.length > 0) parts.push(`BYMONTH=${compressList(ctx.months)}`);
  if (ctx.minuteField === null || ctx.hourField === null) {
    notes.push('no time of day given; assumed 00:00');
  }
  parts.push(`BYHOUR=${ctx.hourField ?? '0'}`, `BYMINUTE=${ctx.minuteField ?? '0'}`);
  const full = sorted.map((d) => DOW_FULL[d]);
  const names = full.length > 1 ? `${full.slice(0, -1).join(', ')} and ${full[full.length - 1]}` : full[0];
  const phrase = interval === 2 ? `every other ${names}` : `every ${interval} weeks on ${names}`;
  notes.push(
    `standard cron cannot express "${phrase}": it has no way to count weeks, so this is an RRULE instead. With no DTSTART it counts weeks from the start of the preview window, so your real schedule may fall in a different week`,
  );
  return { cron: null, rrule: parts.join(';'), notes };
}
