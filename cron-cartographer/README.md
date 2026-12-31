# Cron Cartographer

**See exactly when your cron actually fires.** Paste a cron expression, an
RRULE, a GitHub Actions `on.schedule` snippet, or plain English like
"every weekday at 4:15am", and Cron Cartographer renders every firing over
the next 30, 90, or 365 days on an interactive calendar heatmap, converts
between any two time zones, and explains the schedule in plain English.

Live: [cron-cartographer.hintwise.org](https://cron-cartographer.hintwise.org)

![Typing "every 2 hours on weekends" becomes cron 0 */2 * * 0,6 with a weekends-only heatmap, then the 365-day view of 0 0 13 * 5 shows cron firing on every Friday and every 13th, with one day's fire times](demo.gif)

Implements idea #1 ("Cron Cartographer") from the
[2026-09-02 ideas day](https://github.com/pisanuw/daily-project-ideas)
of `pisanuw/daily-project-ideas`.

## What it does

- **Four input formats, auto-detected.** Five-field cron (lists, ranges,
  steps, month/weekday names, `@daily`-style shortcuts, `7`-as-Sunday,
  wrap-around ranges like `FRI-MON`), a practical RFC 5545 RRULE subset
  (`FREQ`, `INTERVAL`, `BYDAY` with ordinals like `1MO`/`-1FR`,
  `BYMONTHDAY`, `BYMONTH`, `BYHOUR`, `BYMINUTE`, `COUNT`, `UNTIL`), pasted
  GitHub Actions `on.schedule` YAML, and deterministic natural language.
- **GitHub Actions schedules as GitHub runs them.** Each entry's optional
  `timezone:` key (an IANA name such as `America/New_York`) sets the zone
  the schedule runs in, and UTC without one, as GitHub's
  [schedule docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
  say. A run that falls in the hour skipped in spring moves to the next
  valid time (2:30 AM becomes 3:00 AM), as those docs say. The app warns
  when an entry uses an `@daily`-style shortcut, which GitHub does not
  accept, or asks for runs more often than every 5 minutes, GitHub's
  shortest interval.
- **Calendar heatmap.** One cell per day, color-coded by firing count,
  with exact fire times on hover/click, month labels, and a 30/90/365-day
  preview window.
- **Real cron semantics.** The vixie day-of-month/day-of-week union rule
  (`0 0 13 * 5` fires on the 13th *or* any Friday), `5/15`-style implicit
  ranges, and honest handling of what cron cannot express.
- **Time-zone aware, exactly.** Pick the zone the schedule runs in and a
  separate zone to view it in. Offset transitions are resolved to the
  minute from the browser's own IANA database, so DST is handled honestly:
  firings inside a spring-forward gap are reported as skipped (as system
  cron skips them; a GitHub Actions schedule moves them to the next valid
  time instead) and ambiguous fall-back times fire once, at the earlier
  instant.
- **Plain-English descriptions** of every parsed schedule, plus a
  next-25-firings table in both zones with relative countdowns.
- **Shareable URLs.** The input, both zones, and the window are encoded in
  query params; nothing is stored anywhere.

## What replaced the suggested APIs

The original idea suggested the Claude API for natural-language-to-cron and
the `cronstrue`/`cron-parser` npm packages. Everything here is hand-written
and deterministic instead: a rule-based English parser (with explicit notes
about every assumption it makes, and honest `null` for what it cannot
understand), a hand-rolled cron parser/describer, and a transition-table
time-zone engine on top of `Intl`. Zero runtime dependencies, no API keys,
and the same input always produces the same answer, offline.

## Honest limitations

- The natural-language converter is a fixed rule set, not a language model:
  it covers the common phrasings (intervals, times, weekdays, day-of-month,
  months, quarterly) and returns "could not understand" for the rest.
  Phrases like "last Friday of every month" or "second Tuesday of each
  month" become an RRULE (`FREQ=MONTHLY;BYDAY=-1FR;...`) with a note
  explaining why: five-field cron ORs day-of-month with day-of-week, so it
  cannot say them. "Every other Tuesday" and "every 3 weeks on Monday"
  also become an RRULE (`FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;...`), with a note:
  cron cannot count weeks, and with no `DTSTART` the weeks count from the
  start of the preview window, so the real schedule may fall in a different
  week. "The 1st and 15th" becomes day-of-month `1,15`, and "july 4th" or
  "the 4th of july" sets both the month and the day. "The last weekday",
  "every other weekday", "the last day of the month", month and day pairs
  cron cannot say ("jan 1st and jul 4th"), a year or a range of days ("dec
  25 2026", "dec 24-26"), and ordinals that count weeks, months or minutes
  ("every 2nd week", "the 15th minute") are refused rather than guessed. So
  is a number, a part of the day or a "week" that no rule reads ("dec 25 and
  26", "dec 25 21h", "dec 25 morning"), and a 24-hour time without "at"
  ("every weekday 17:45"), unless the phrase is only day names and the time
  ("sat 10:00"). After a month and day, any word outside a short list is
  refused ("dec 25 at nine", "jan 1st at midday", "dec 25 at 9am please"), and
  so is a second day rule ("monday, dec 25th"). The same holds for an "Nth"
  with neither "the" nor a month beside it, which may count anything ("every
  monday at 9am for 2nd team", "10th working day of the month", "15th of the
  month at nine"), and for "every other Tuesday" and "every N weeks", which
  take only days, times and "in <month>" ("every 2 weeks except monday" is
  refused). Dotted "a.m." and "p.m." are read only after "at" and where they
  repeat the hour ("at 8 a.m.", "at 12 p.m."): next to a date "at 9 p.m." is
  refused, and elsewhere it still gives 09:00. A time is read once, so "every
  day in december 9 am" is not December 9th, and "9.30pm" is read as 9:30 pm.
- A GitHub Actions snippet with several `cron:` entries previews the first
  one (each entry is still checked for the warnings above). GitHub's docs
  do not say what happens in the hour repeated in autumn; the preview runs
  the schedule once, at the earlier instant. GitHub can also start a
  scheduled run late, or drop it, when it is busy, so the heatmap shows the
  schedule, not a promise of when the runs start.
- RRULE support is the subset listed above; `BYSETPOS`, `BYWEEKNO`,
  `BYYEARDAY`, and `WKST`-dependent expansion are not implemented, and a
  pasted RRULE has no `DTSTART`, so expansion anchors at the start of the
  preview window.
- Seconds-resolution (six-field) cron is rejected with an explanatory error.

## Develop

```bash
npm install
npm run dev        # local dev server
npm test           # vitest
npm run coverage   # vitest with v8 coverage (thresholds: 85% everywhere)
npm run lint       # eslint
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + vite build to dist/
```

146 tests cover the cron parser, describer, natural-language converter,
RRULE parser/expander, time-zone engine (including exact 2026 DST
transition instants for America/Los_Angeles), heatmap aggregation, share
links, GitHub Actions schedules (time zones, the spring-forward rule, the
warnings), and input auto-detection.

## Architecture

```
src/core/          pure, dependency-free engine (all unit-tested)
  cron.ts          five-field parser + day/wall matching + GHA extraction
  describe.ts      schedule -> plain English
  nl.ts            English -> cron, or RRULE where cron cannot say it
  rrule.ts         RRULE parser + wall-time expansion
  tz.ts            offset-transition tables over Intl; exact conversions
  expand.ts        firing enumeration + per-day heatmap aggregation
  interpret.ts     input auto-detection (cron / RRULE / GHA / English)
  share.ts         URL query-param state
src/ui/app.ts      vanilla-TS DOM layer (heatmap, tables, controls)
```

The deploy is a static Netlify site configured by
[`deploy/target.yml`](./deploy/target.yml); the monorepo deploy workflow
auto-discovers it.
