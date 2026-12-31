import type { Schedule } from './types.js';
import { CronParseError, extractGithubActionsSchedules, parseCron, shortestGapMinutes } from './cron.js';
import { describeCron, describeRRule } from './describe.js';
import { RRuleParseError, parseRRule } from './rrule.js';
import { naturalLanguageToCron } from './nl.js';
import { isValidZone, observesDst } from './tz.js';

/**
 * Turn whatever the user pasted into a schedule: a cron expression, an
 * RRULE, a GitHub Actions `on.schedule` snippet, or an English phrase.
 */

export type InputKind = 'cron' | 'rrule' | 'github-actions' | 'natural-language';

export interface Interpreted {
  ok: true;
  kind: InputKind;
  schedule: Schedule;
  /** The five-field cron this resolves to (absent for RRULE input). */
  cron: string | null;
  description: string;
  notes: string[];
  /**
   * The zone the input itself says the schedule runs in: for a GitHub
   * Actions snippet, its `timezone:` key or else UTC. Null for other input,
   * where the "Schedule runs in" control decides.
   */
  scheduleZone: string | null;
}

export interface InterpretFailure {
  ok: false;
  error: string;
  hint: string;
}

function isCron(text: string): boolean {
  try {
    parseCron(text);
    return true;
  } catch {
    return false;
  }
}

export function interpretInput(raw: string): Interpreted | InterpretFailure {
  let text = raw.trim();
  if (text.length === 0) {
    return { ok: false, error: 'nothing to parse', hint: 'Paste a cron expression, an RRULE, or plain English like "every weekday at 4:15am".' };
  }

  if (/^RRULE\s*:/i.test(text) || /(^|;)\s*FREQ=/i.test(text)) {
    try {
      const schedule = parseRRule(text);
      return {
        ok: true,
        kind: 'rrule',
        schedule,
        cron: null,
        description: describeRRule(schedule),
        notes: [
          'RRULE has no DTSTART here, so expansion anchors at the start of the preview window.',
        ],
        scheduleZone: null,
      };
    } catch (e) {
      if (e instanceof RRuleParseError) {
        return { ok: false, error: `RRULE: ${e.message}`, hint: 'Supported parts: FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYMONTH, BYHOUR, BYMINUTE, COUNT, UNTIL.' };
      }
      throw e;
    }
  }

  // A comment beside a plain cron ("0 13 * * 1 # every monday at 9am") is a remark, never
  // the schedule. A "#1" with no space before it can be cron ("MON#1"), so it stays.
  const uncommented = text.replace(/(?:^|\s)#.*|#(?!\d).*/gm, '').trim();
  if (isCron(uncommented)) text = uncommented;

  const ghSchedules = extractGithubActionsSchedules(text);
  if (ghSchedules.length > 0) return interpretGithubActions(ghSchedules);
  if (/cron["']?\s*:/.test(text)) {
    // Every entry is commented out or empty. Refuse: the text after a "#" is a
    // remark ("0 13 * * 1 # every monday at 9am ET"), not the schedule.
    return {
      ok: false,
      error: 'this has a "cron:" key but no active cron entry',
      hint: 'Write the schedule after the key, as in - cron: "0 9 * * 1". Remove the "#" in front of a commented-out entry. For plain English, leave out "cron:".',
    };
  }
  // The same for several cron lines, each with its remark.
  if (uncommented.split('\n').some(isCron)) text = uncommented;

  const looksLikeCron =
    /^[\d*@]/.test(text) ||
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sun|mon|tue|wed|thu|fri|sat)([-,/]|$)/i.test(
      text.split(/\s/)[0] ?? '',
    );
  try {
    const schedule = parseCron(text);
    return {
      ok: true,
      kind: 'cron',
      schedule,
      cron: schedule.source,
      description: describeCron(schedule),
      notes: [],
      scheduleZone: null,
    };
  } catch (e) {
    if (!(e instanceof CronParseError)) throw e;
    // Fall through to natural language, but keep the cron error around: if
    // the input clearly wanted to be cron, that error is the useful one.
    const nl = naturalLanguageToCron(text);
    if (nl !== null && nl.rrule !== null) {
      // Phrases like "the last Friday of the month" that cron cannot say.
      const schedule = parseRRule(nl.rrule);
      return {
        ok: true,
        kind: 'natural-language',
        schedule,
        cron: null,
        description: describeRRule(schedule),
        notes: nl.notes,
        scheduleZone: null,
      };
    }
    if (nl !== null && nl.cron !== null) {
      try {
        const schedule = parseCron(nl.cron);
        return {
          ok: true,
          kind: 'natural-language',
          schedule,
          cron: schedule.source,
          description: describeCron(schedule),
          notes: nl.notes,
          scheduleZone: null,
        };
      } catch {
        // A bug in the NL builder produced an invalid cron; report honestly.
        return { ok: false, error: `converted "${text}" to "${nl.cron}", which did not parse`, hint: 'Please rephrase, or write the cron expression directly.' };
      }
    }
    if (looksLikeCron) {
      return { ok: false, error: e.message, hint: 'Cron fields: minute hour day-of-month month day-of-week, e.g. "15 4 * * 1-5".' };
    }
    return {
      ok: false,
      error: 'could not understand that as cron, RRULE, or a schedule phrase',
      hint: 'Try "every weekday at 4:15am", "*/10 * * * *", or "FREQ=WEEKLY;BYDAY=MO,FR".',
    };
  }
}

/** GitHub's documented limits for `on.schedule` (docs.github.com, events that trigger workflows, "schedule"). */
const GITHUB_MIN_INTERVAL_MINUTES = 5;

function githubWarnings(entry: { cron: string }, label: string): string[] {
  const out: string[] = [];
  if (entry.cron.trim().startsWith('@')) {
    let fields = '';
    try {
      fields = `; write it as five fields, "${parseCron(entry.cron).source}"`;
    } catch {
      // An unknown shortcut: the parse error says so.
    }
    out.push(`GitHub Actions does not accept "${entry.cron.trim()}"${label}: it does not support the @yearly, @monthly, @weekly, @daily, @hourly or @reboot shortcuts${fields}.`);
    return out;
  }
  try {
    const gap = shortestGapMinutes(parseCron(entry.cron));
    if (gap !== null && gap < GITHUB_MIN_INTERVAL_MINUTES) {
      out.push(`GitHub Actions runs a schedule at most once every ${GITHUB_MIN_INTERVAL_MINUTES} minutes, and "${entry.cron.trim()}"${label} asks for a run every ${gap === 1 ? 'minute' : `${gap} minutes`}, so GitHub runs it less often than the heatmap shows.`);
    }
  } catch {
    // A later entry that does not parse is not previewed.
  }
  return out;
}

function interpretGithubActions(entries: Array<{ cron: string; timezone: string | null }>): Interpreted | InterpretFailure {
  const first = entries[0];
  const zone = first.timezone ?? 'UTC';
  if (first.timezone !== null && !isValidZone(first.timezone)) {
    return {
      ok: false,
      error: `timezone "${first.timezone}" is not a time zone this browser knows`,
      hint: 'GitHub Actions takes an IANA time zone name, such as "America/New_York" or "Europe/Berlin".',
    };
  }
  let schedule;
  try {
    schedule = parseCron(first.cron);
  } catch (e) {
    if (e instanceof CronParseError) {
      return { ok: false, error: `cron "${first.cron}": ${e.message}`, hint: 'GitHub Actions uses standard five-field cron syntax.' };
    }
    throw e;
  }
  const notes: string[] = [];
  entries.forEach((entry, i) => {
    notes.push(...githubWarnings(entry, entries.length > 1 ? ` (entry ${i + 1})` : ''));
  });
  if (first.timezone === null) {
    notes.push('No timezone key, so GitHub Actions runs this schedule in UTC.');
  } else {
    const dst = observesDst(zone, new Date().getUTCFullYear())
      ? ', with daylight saving time: a run in the hour skipped in spring moves to the next valid time (2:30 AM becomes 3:00 AM)'
      : '';
    notes.push(`GitHub Actions runs this schedule in ${zone}, from its timezone key${dst}.`);
  }
  if (entries.length > 1) {
    notes.push(`the snippet lists ${entries.length} cron entries; previewing the first (${first.cron})`);
  }
  return {
    ok: true,
    kind: 'github-actions',
    schedule,
    cron: schedule.source,
    description: describeCron(schedule),
    notes,
    scheduleZone: zone,
  };
}
