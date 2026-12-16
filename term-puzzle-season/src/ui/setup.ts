/**
 * The season setup page (SPEC section 4, screen 3; AC-21, AC-22, AC-26, AC-27), the organiser's only.
 *
 * "Save season" writes the season, the group's zone and retention, and the season's puzzles through the Data API under
 * row level security: positions 1 to N and each `open_at` and `close_at` from `buildSchedule`. The times are written
 * again only when the schedule changed (the zone, the cadence, the first opening, the window or the puzzles picked), so
 * a time the organiser edited by hand for one puzzle survives a save of the policy (D-30). A puzzle that is replaced has
 * its unclaimed inputs removed by `reset_pool` first, and none is replaced or removed once a player has an input for
 * it (`already_claimed`). After the save the page makes the inputs every library puzzle still needs, up to the group's
 * `max_players`, and says how many each has from `pool_status` (AC-22). "Make more inputs" raises `max_players` and
 * adds the difference.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { CODE_MESSAGES, inputsReadySentence, messageFor, pickedSentence, playersSentence, retentionSentence, TEXT, unpickedSentence } from '../core/messages';
import { forwardSlots, openedFirst, placeAfterOpened, planMoves, planSeason } from '../core/plan';
import { AI_POLICIES, isPolicy } from '../core/policy';
import { buildSchedule, localText, localToIso, offsetLabel, validZone, wallAt, wallText, type Cadence } from '../core/schedule';
import { cleanName } from '../core/text';
import { currentZoneName, puzzleStateText, sortedZones } from '../core/zones';
import { LIBRARY, puzzleByKey, type LibraryPuzzle } from '../engine';
import { ApiError, type Api, type GroupRow, type SeasonPuzzleRow, type SeasonRow } from '../lib/api';
import type { Ctx } from './context';
import { h, paragraphs } from './dom';
import { topUp } from './inputs';
import { drawSeeds } from '../core/pool';
import { alertLine, backTo, isRefusal, statusLine } from './parts';

const HOUR = 3_600_000;

/** A sentence for a thrown error: a mapped code where there is one, else the general one. */
function errorSentence(e: unknown): string {
  return e instanceof ApiError && e.code !== 'network' ? messageFor(e.code) : CODE_MESSAGES.network;
}

/** The first opening offered for a season with no puzzles: tomorrow at 09:00 in the zone. */
export function defaultFirstOpen(tz: string, now: number): string {
  const zone = validZone(tz) ? tz : 'UTC';
  const today = wallAt(zone, now);
  const d = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));
  return wallText({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: 9, minute: 0 });
}

const defaultWindow = (c: Cadence) => (c === 'daily' ? 24 : 168);

type OrderAction = 'up' | 'down' | 'remove';

interface Loaded {
  group: GroupRow;
  season: SeasonRow;
  puzzles: SeasonPuzzleRow[];
  counts: { id: string; title: string; total: number }[];
}

async function load(a: Api, groupId: string, seasonId: string): Promise<Loaded | 'not_member' | 'not_allowed'> {
  const group = await a.group(groupId);
  if (!group) return 'not_member';
  const seasons = await a.seasons(groupId);
  const season = seasons.find((s) => s.id === seasonId);
  if (!season) return 'not_member';
  const puzzles = await a.puzzles([seasonId]);
  const counts: Loaded['counts'] = [];
  for (const p of puzzles.filter((x) => x.kind === 'library')) {
    const s = await a.poolStatus(p.id);
    if (isRefusal(s)) return 'not_allowed';
    counts.push({ id: p.id, title: p.title, total: s.total });
  }
  return { group, season, puzzles, counts };
}

/**
 * What the organiser typed and has not saved, carried across a redraw of the page from the database (review R2.1-1,
 * R2.1-3): each control's value or checked state, keyed by its `data-carry` or its id, only where it differs from what
 * the page drew from the database.
 */
export type Carry = Record<string, string | boolean>;

/**
 * The mark of a schedule save that did not finish (review R2.3-1). A failed save may already have written part of the
 * new schedule (the season's cadence, puzzle 1's times), so the page drawn again reads it back as stored and could not
 * tell that the other puzzles still have the old times. A drawing with this mark in its carry treats the schedule as
 * changed on its next save, which writes every time from `buildSchedule` with the fields shown. It is no control's key.
 */
export const UNFINISHED = '#schedule-unfinished';
/**
 * The mark's value for a save that changed only the puzzles picked (review R3.2-1): such a save is finished the way it
 * began, by `placeAfterOpened`, so a puzzle that has opened keeps its times on the save that finishes it too. Any other
 * unfinished save's mark is `true`, and the next save writes every time.
 */
export const PICKS_ONLY = 'picks';
/**
 * Beside a `PICKS_ONLY` mark, the schedule fields (zone, first opening, cadence, window) as they were when that save was
 * pressed (review R3.3-2). The next save is again a save of only the picks while its fields equal these; a field typed
 * while the failed save was on its way, which the redraw brings back, then counts as a change. It is no control's key.
 */
export const PICKS_FIELDS = '#picks-fields';

/** The library puzzles an order holds: known keys only, each once, in the order given (AC-44). */
export function orderKeys(value: string): string[] {
  const out: string[] = [];
  for (const k of value.split(',')) if (puzzleByKey(k) && !out.includes(k)) out.push(k);
  return out;
}

export interface SetupOptions {
  /**
   * What was typed and not saved, put back over the database's values. A function is called when the database has been
   * read, so what is typed while the page is read again is kept too (review R2.3-3).
   */
  carry?: Carry | (() => Carry);
  /**
   * A redraw from a page already on screen: the page stays until the reload has succeeded, and when it fails this is
   * called instead of drawing the load's error (review R2.2-5).
   */
  onLoadFail?: () => void;
}

/** The key under which an unfinished save's form is kept for this tab (review R2.2-1: a reload after a failed save). */
export const pendingKey = (seasonId: string) => `term-puzzle-season.unfinishedSave.${seasonId}`;

/**
 * The record holds whose form it is (m2 top-tier recheck, TR-tps-7): another person's record is never read, and the
 * change of person removes every record that is not the new person's.
 */
interface PendingRecord {
  person: string | null;
  carry: Carry;
}

function readPending(ctx: Ctx, seasonId: string): Carry | null {
  try {
    const raw = ctx.storage?.getItem(pendingKey(seasonId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Partial<PendingRecord>;
    if (rec.person !== ctx.personId() || !rec.carry || typeof rec.carry !== 'object' || Array.isArray(rec.carry)) return null;
    return rec.carry;
  } catch {
    return null;
  }
}
function writePending(ctx: Ctx, seasonId: string, carry: Carry | null): void {
  try {
    if (carry) ctx.storage?.setItem(pendingKey(seasonId), JSON.stringify({ person: ctx.personId(), carry } satisfies PendingRecord));
    else ctx.storage?.removeItem(pendingKey(seasonId));
  } catch {
    /* blocked storage: the page still carries the form while it is open */
  }
}

/** The tab's storage as far as the change of person needs it: its keys can be listed (sessionStorage). */
export interface ListableStore {
  readonly length?: number;
  key?(i: number): string | null;
  getItem(k: string): string | null;
  removeItem(k: string): void;
}

/** Removes every unfinished save's record that is not `person`'s (TR-tps-7); nothing when the store cannot list keys. */
export function clearPending(store: ListableStore | null | undefined, person: string | null): void {
  try {
    if (!store || typeof store.key !== 'function' || typeof store.length !== 'number') return;
    const prefix = pendingKey('');
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    for (const k of keys) {
      let owner: unknown = undefined;
      try {
        owner = (JSON.parse(store.getItem(k) ?? 'null') as { person?: unknown } | null)?.person;
      } catch {
        /* unreadable: removed */
      }
      if (person === null || owner !== person) store.removeItem(k);
    }
  } catch {
    /* blocked storage: nothing to clear */
  }
}

export async function showSetup(ctx: Ctx, v: number, a: Api, groupId: string, seasonId: string, said = '', opts: SetupOptions = {}): Promise<void> {
  if (!opts.onLoadFail) ctx.show(statusLine(TEXT.loadingSetup));
  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(a, groupId, seasonId);
  } catch {
    if (!ctx.live(v)) return;
    if (opts.onLoadFail) opts.onLoadFail();
    else ctx.show(ctx.retry(TEXT.setupFailed, ctx.render));
    return;
  }
  if (!ctx.live(v)) return;
  if (typeof loaded === 'string' || loaded.group.user_id !== ctx.personId()) {
    ctx.show(alertLine(messageFor(typeof loaded === 'string' ? loaded : 'not_allowed')), backTo('#/', 'Back to your groups'));
    return;
  }
  // A save that did not finish in this tab, before a reload: its form comes back, and the page says so (R2.2-1).
  let carry = typeof opts.carry === 'function' ? opts.carry() : opts.carry;
  if (!carry) {
    const pending = readPending(ctx, seasonId);
    if (pending) {
      carry = pending;
      said = said || TEXT.unfinishedSave;
    }
  }
  draw(ctx, v, a, loaded, said, carry ?? {});
}

/** The schedule's controls: carried together, so the wall time shown stays paired with the zone chosen (R2.2-1). */
const SCHEDULE = /^setup-(zone|first|window|cadence-|puzzle-)/;

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const keyOf = (el: Control) => el.dataset.carry ?? el.id;
const stateOf = (el: Control): string | boolean => (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? el.checked : el.value);
function setState(el: Control, v: string | boolean): void {
  if (typeof v === 'boolean' && el instanceof HTMLInputElement) el.checked = v;
  else if (typeof v === 'string') el.value = v;
}

function radio(name: string, value: string, label: string, checked: boolean): HTMLElement {
  const id = `${name}-${value}`;
  return h('div', { class: 'check' }, h('input', { type: 'radio', id, name, value, checked }), h('label', { for: id }, label));
}

function draw(ctx: Ctx, v: number, a: Api, data: Loaded, said: string, carry: Carry): void {
  const { group, season, puzzles, counts } = data;
  /** True after a redraw could not read the database: the page's rows may be out of date (R2.2-5). */
  let stale = false;
  /** True while a schedule save has not finished: the next save writes every time (R2.3-1). */
  let unfinished = carry[UNFINISHED] === true || carry[UNFINISHED] === PICKS_ONLY;
  /** The unfinished save changed only the puzzles picked (review R3.2-1). */
  let unfinishedPicks = carry[UNFINISHED] === PICKS_ONLY;
  /** That save's schedule fields as pressed (review R3.3-2); null without a picks-only mark or from an older record. */
  let picksFields: string | null = unfinishedPicks && typeof carry[PICKS_FIELDS] === 'string' ? (carry[PICKS_FIELDS] as string) : null;
  const now = ctx.now();
  const library = puzzles.filter((p) => p.kind === 'library');
  const first = puzzles[0];
  // The group's zone under its current name (AC-60): shown and compared so, never rewritten only by being shown.
  const groupZone = currentZoneName(group.tz);
  const initial = {
    tz: groupZone,
    first: first ? localText(validZone(group.tz) ? group.tz : 'UTC', first.open_at) : defaultFirstOpen(group.tz, now),
    cadence: (season.cadence === 'weekly' ? 'weekly' : 'daily') as Cadence,
    window: first ? Math.max(1, Math.round((Date.parse(first.close_at) - Date.parse(first.open_at)) / HOUR)) : defaultWindow(season.cadence === 'weekly' ? 'weekly' : 'daily'),
    keys: library.map((p) => p.puzzle_key as string),
  };

  // ---- the form ----
  const name = h('input', { id: 'setup-name', type: 'text', maxlength: limits.seasonNameMax, value: season.name, autocomplete: 'off' });
  const cadence = h('fieldset', { id: 'setup-cadence' }, h('legend', {}, 'How often a puzzle opens'), radio('setup-cadence', 'daily', 'Daily', initial.cadence === 'daily'), radio('setup-cadence', 'weekly', 'Weekly', initial.cadence === 'weekly'));
  const firstOpen = h('input', { id: 'setup-first', type: 'datetime-local', value: initial.first, 'aria-describedby': 'setup-zone-hint' });
  const zone = h('select', { id: 'setup-zone', 'aria-describedby': 'setup-zone-hint' });
  const zones = sortedZones(ctx.zones());
  for (const z of zones.includes(groupZone) ? zones : [groupZone, ...zones]) zone.append(h('option', { value: z, selected: z === groupZone }, z));
  const zoneHint = h('p', { id: 'setup-zone-hint', class: 'hint' });
  const windowHours = h('input', { id: 'setup-window', type: 'number', min: limits.windowHoursMin, max: limits.windowHoursMax, step: 1, value: initial.window, inputmode: 'numeric' });
  // The puzzles picked, in order (AC-44): one hidden control holds the order, so it is carried and compared like every
  // other field; the list and its buttons are drawn from it.
  const order = h('input', { id: 'setup-puzzle-order', type: 'hidden', value: initial.keys.join(',') });
  const orderList = h('ol', { id: 'setup-order', class: 'order-list' });
  const noPicks = h('p', { id: 'setup-no-picks', class: 'hint', tabindex: -1 }, TEXT.noPicks);
  const picksStatus = h('p', { id: 'setup-picks-status', role: 'status', 'aria-live': 'polite' });
  const picks = h('fieldset', { id: 'setup-puzzles' }, h('legend', {}, 'Puzzles in this season, in order'), order, orderList, noPicks, picksStatus);
  const setOrder = (keys: string[], focus?: { key: string; action: OrderAction }) => {
    order.value = keys.join(',');
    drawOrder(focus);
  };
  const move = (key: string, by: -1 | 1) => {
    const keys = orderKeys(order.value);
    const i = keys.indexOf(key);
    const j = i + by;
    if (i < 0 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys, { key, action: by < 0 ? 'up' : 'down' });
    picksStatus.textContent = pickedSentence(puzzleByKey(key)?.title ?? key, j + 1);
  };
  const remove = (key: string) => {
    const keys = orderKeys(order.value);
    const i = keys.indexOf(key);
    if (i < 0) return;
    keys.splice(i, 1);
    // The focus goes to the next puzzle's row, or the one before, or the list's empty sentence: never to a button, so a
    // second Enter removes nothing more (review R4.1-2).
    const neighbour = keys[Math.min(i, keys.length - 1)];
    setOrder(keys, neighbour ? { key: neighbour, action: 'remove' } : undefined);
    if (!neighbour) noPicks.focus();
    picksStatus.textContent = unpickedSentence(puzzleByKey(key)?.title ?? key);
  };
  const add = (key: string) => {
    const keys = orderKeys(order.value);
    const title = puzzleByKey(key)?.title ?? key;
    if (keys.includes(key)) return void (picksStatus.textContent = CODE_MESSAGES.puzzle_taken);
    if (keys.length >= limits.puzzlesPerSeasonMax) return void (picksStatus.textContent = CODE_MESSAGES.too_many_puzzles);
    setOrder([...keys, key]);
    picksStatus.textContent = pickedSentence(title, keys.length + 1);
  };
  function drawOrder(focus?: { key: string; action: OrderAction }): void {
    const keys = orderKeys(order.value);
    orderList.replaceChildren(
      ...keys.map((key, i) => {
        const p = puzzleByKey(key) as LibraryPuzzle;
        // A move button at an end is `aria-disabled`, not `disabled`, so it keeps the focus after the move that took the
        // puzzle there, and a second Enter there does nothing (review R4.1-2).
        const button = (action: OrderAction, label: string, atEnd: boolean, onClick: () => void) => {
          const b = h('button', { type: 'button', id: `order-${action}-${key}`, class: 'small', 'aria-label': `${label}: ${p.title}`, 'aria-disabled': atEnd ? 'true' : null }, label);
          b.addEventListener('click', () => {
            if (b.getAttribute('aria-disabled') !== 'true') onClick();
          });
          // A held key acts once: Chromium presses a focused button again at every repeat of a held Enter.
          b.addEventListener('keydown', (e) => {
            if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
          });
          return b;
        };
        return h(
          'li',
          { 'data-key': key },
          h('span', { class: 'order-title', id: `order-title-${key}`, tabindex: -1 }, `${p.title} (Level ${p.level})`),
          h(
            'span',
            { class: 'order-buttons' },
            button('up', 'Move up', i === 0, () => move(key, -1)),
            button('down', 'Move down', i === keys.length - 1, () => move(key, 1)),
            button('remove', 'Remove', false, () => remove(key)),
          ),
        );
      }),
    );
    noPicks.hidden = keys.length > 0;
    if (!focus) return;
    // After a move the focus stays on the button pressed, also when it has reached an end; after "Remove" it goes to
    // the next puzzle's title (review R4.1-2).
    document.getElementById(focus.action === 'remove' ? `order-title-${focus.key}` : `order-${focus.action}-${focus.key}`)?.focus();
  }
  // The library to pick from (AC-43): by level, each puzzle with its level in words, its blurb and concepts, "Add to
  // the season" and "Try it". "Try it" draws a seed in the page and reads and writes nothing stored.
  const libraryBox = h('section', { id: 'setup-library', 'aria-labelledby': 'library-heading' }, h('h4', { id: 'library-heading' }, 'The puzzle library'));
  for (const level of [1, 2, 3] as const) {
    const list = h('ul', { class: 'library-list' });
    for (const p of LIBRARY.filter((x) => x.level === level)) {
      const tryBox = h('div', { id: `try-${p.id}`, class: 'try', hidden: true });
      const addButton = h('button', { type: 'button', id: `pick-add-${p.id}`, 'aria-label': `Add to the season: ${p.title}` }, 'Add to the season');
      const tryButton = h('button', { type: 'button', id: `pick-try-${p.id}`, 'aria-label': `Try it: ${p.title}`, 'aria-controls': tryBox.id }, 'Try it');
      addButton.addEventListener('click', () => add(p.id));
      tryButton.addEventListener('click', () => showTry(p, tryBox));
      list.append(
        h(
          'li',
          { class: 'library-item', 'data-key': p.id },
          h('h6', { id: `pick-title-${p.id}` }, p.title),
          h('p', { class: 'level' }, `Level ${p.level}`),
          h('p', {}, p.blurb),
          h('p', { class: 'hint' }, `Practises: ${p.concepts.join(', ')}.`),
          h('p', { class: 'library-buttons' }, addButton, ' ', tryButton),
          tryBox,
        ),
      );
    }
    libraryBox.append(h('h5', {}, `Level ${level}`), list);
  }
  /** "Try it" (AC-43): a fresh seed from crypto.getRandomValues, its input from `generate`, both statements, the answers on request. */
  function showTry(p: LibraryPuzzle, box: HTMLElement): void {
    const [seed] = drawSeeds(1, ctx.random);
    const g = p.generate(seed);
    const inputId = `try-${p.id}-input`;
    const answers = h('p', { id: `try-${p.id}-answers`, class: 'try-answers', hidden: true }, ...g.answers.map((ans, i) => h('span', { class: 'try-answer' }, `Stage ${i + 1}: ${ans}`)));
    const reveal = h('button', { type: 'button', id: `try-${p.id}-reveal`, 'aria-expanded': 'false', 'aria-controls': answers.id }, TEXT.showAnswers);
    reveal.addEventListener('click', () => {
      answers.hidden = !answers.hidden;
      reveal.setAttribute('aria-expanded', String(!answers.hidden));
      reveal.textContent = answers.hidden ? TEXT.showAnswers : TEXT.hideAnswers;
    });
    const input = h('textarea', { id: inputId, class: 'try-input', readonly: true, rows: Math.min(8, g.input.split('\n').length), spellcheck: 'false' });
    input.value = g.input;
    box.replaceChildren(
      h('p', { class: 'hint' }, TEXT.tryIntro),
      h('label', { for: inputId }, `Example input for ${p.title}`),
      input,
      ...p.stages.flatMap((st, i) => [h('p', { class: 'try-stage' }, h('strong', {}, `Stage ${i + 1}`)), ...paragraphs(st.statement)]),
      reveal,
      answers,
    );
    box.hidden = false;
  }
  const policy = h('fieldset', { id: 'setup-ai', tabindex: -1 }, h('legend', {}, 'AI help in this season'), ...AI_POLICIES.map((p) => radio('setup-ai', p.value, p.label, season.ai_policy === p.value)));
  const note = h('textarea', { id: 'setup-ai-note', maxlength: limits.aiNoteMax, rows: 3 });
  note.value = season.ai_note ?? '';
  const showTimes = h('input', { id: 'setup-show-times', type: 'checkbox', checked: season.show_times });
  const retention = h('input', { id: 'setup-retention', type: 'number', min: limits.retentionDaysMin, max: limits.retentionDaysMax, step: 1, value: group.retention_days, inputmode: 'numeric', 'aria-describedby': 'setup-retention-hint' });
  const save = h('button', { id: 'setup-save', type: 'submit', class: 'primary' }, 'Save season');
  // Empty when drawn; the sentence goes in once the page is on screen, so a screen reader announces it (R2.2-9).
  const status = h('p', { id: 'setup-status', role: 'status', 'aria-live': 'polite' });

  const chosenPolicy = () => (policy.querySelector('input:checked') as HTMLInputElement | null)?.value ?? null;
  const chosenCadence = (): Cadence => ((cadence.querySelector('input:checked') as HTMLInputElement | null)?.value === 'weekly' ? 'weekly' : 'daily');
  const chosenKeys = () => orderKeys(order.value);
  const label = () => {
    save.textContent = chosenPolicy() ? 'Save season' : 'Save season: choose an AI-use policy first';
  };
  const hint = () => {
    const tz = zone.value;
    if (!validZone(tz)) {
      zoneHint.textContent = tz;
      return;
    }
    const at = localToIso(tz, firstOpen.value);
    zoneHint.textContent = `${currentZoneName(tz)}, ${offsetLabel(tz, at ? Date.parse(at) : now)}`;
  };
  policy.addEventListener('change', label);
  zone.addEventListener('change', hint);
  firstOpen.addEventListener('input', hint);
  cadence.addEventListener('change', () => {
    // The window follows the cadence while the organiser has not typed one of their own.
    const c = chosenCadence();
    if (Number(windowHours.value) === defaultWindow(c === 'daily' ? 'weekly' : 'daily')) windowHours.value = String(defaultWindow(c));
  });

  const form = h(
    'form',
    { id: 'setup-form', 'aria-labelledby': 'setup-heading', novalidate: true },
    h('h3', { id: 'setup-heading' }, 'Season settings'),
    h('label', { for: 'setup-name' }, 'Season name'),
    name,
    cadence,
    h('label', { for: 'setup-first' }, "First opening, in the group's time zone"),
    firstOpen,
    h('label', { for: 'setup-zone' }, "The group's time zone"),
    zone,
    zoneHint,
    h('label', { for: 'setup-window' }, 'Hours each puzzle stays open'),
    windowHours,
    picks,
    libraryBox,
    policy,
    h('label', { for: 'setup-ai-note' }, 'A note for players about AI help (optional, up to 300 characters)'),
    note,
    h('div', { class: 'check' }, showTimes, h('label', { for: 'setup-show-times' }, 'Show when each player solved')),
    h('label', { for: 'setup-retention' }, 'Delete player data N days after the last puzzle closes (N from 7 to 365)'),
    retention,
    h('p', { id: 'setup-retention-hint', class: 'hint' }, `${retentionSentence(group.retention_days)} ${TEXT.csvKeep}`),
    save,
    status,
  );

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (save.disabled) return;
    const fail = (sentence: string) => {
      status.textContent = sentence;
      save.disabled = false;
    };
    // Checked in the page first, as the database checks them (D-24, D-27).
    const cleanSeason = cleanName(name.value, limits.seasonNameMax);
    if (cleanSeason === null) return fail(messageFor('bad_season_name'));
    const ai = chosenPolicy();
    if (!isPolicy(ai)) {
      fail(messageFor('no_policy'));
      policy.focus();
      return;
    }
    const noteText = note.value.trim();
    if ([...noteText].length > limits.aiNoteMax) return fail(messageFor('bad_note'));
    const keep = Number(retention.value);
    if (!Number.isInteger(keep) || keep < limits.retentionDaysMin || keep > limits.retentionDaysMax) return fail(messageFor('bad_retention'));
    const tz = zone.value;
    const keys = chosenKeys();
    const c = chosenCadence();
    const win = Number(windowHours.value);
    const fields = JSON.stringify([tz, firstOpen.value, c, win]);
    // While a save of only the picks is unfinished, the fields carried from it (the first opening as it was before any
    // puzzle was removed) count as unchanged until the organiser changes them (review R3.2-1).
    // Compared with the fields as that save was pressed (review R3.3-2), not as the redraw shows them, which also holds
    // what was typed while it ran; a record from before that mark compares with the fields shown, as before.
    const sameFields = fields === JSON.stringify([initial.tz, initial.first, initial.cadence, initial.window]) || (unfinishedPicks && fields === (picksFields ?? shownFields));
    const changed = unfinished || !sameFields || JSON.stringify(keys) !== JSON.stringify(initial.keys);
    // Only the puzzles picked changed (TR-tps-10): a kept puzzle that has opened keeps its stored times. So also when an
    // earlier save of only the picks is finished (review R3.2-1), unless the organiser has changed a schedule field since.
    const onlyPicks = changed && sameFields && (!unfinished || unfinishedPicks);
    // A stored zone this browser does not know is kept by a save that changes no time (review R2.3-4 (b)); a zone the
    // organiser chose, or a schedule to compute, still needs one this browser knows.
    if (!validZone(tz) && (changed || tz !== groupZone)) return fail(messageFor('bad_zone'));
    let slots: { open_at: string; close_at: string }[] = [];
    if (changed && keys.length > 0) {
      // The fields are checked here; when only the picks changed, the slots are taken later, after the opened puzzles
      // (forwardSlots, review R3.2-2).
      const sched = buildSchedule({ tz, firstOpen: firstOpen.value, cadence: c, count: keys.length, windowHours: win });
      if (!sched.ok) return fail(messageFor(sched.error));
      slots = sched.slots;
    }
    if (stale) {
      // The last redraw could not read the database (R2.2-5): read it now, keeping what was typed, before planning.
      save.disabled = true;
      status.textContent = TEXT.loadingSetup;
      void showSetup(ctx, v, a, group.id, season.id, TEXT.readAgain, { carry: carryForSave, onLoadFail: () => fail(CODE_MESSAGES.network) });
      return;
    }
    save.disabled = true;
    status.textContent = TEXT.saving;
    const pg = ctx.personGen();
    const wasUnfinished = unfinished;
    // What was typed, as pressed: it carries the mark only if an earlier schedule save is still unfinished.
    const typed = carryForSave();
    const pressed = new Map(controls.map((el) => [keyOf(el), stateOf(el)]));
    /** True from just before the first write of a schedule save to just after its last one (review R2.F1-1). */
    let started = false;
    let finished = false;
    // Kept for this tab until the save is done, so a reload after a failure brings the form back (R2.2-1).
    writePending(ctx, season.id, typed);
    void (async () => {
      try {
        const at = ctx.now();
        // When only the picks changed, the puzzles that have opened keep their place at the start (review R3.3-1).
        const ordered = onlyPicks ? openedFirst(keys, library, at) : keys;
        const plan = planSeason(library, ordered);
        // Where each puzzle goes when only the picks changed (review R3.1-5): opened ones stay, the rest follow them.
        const after = (from: number, n: number) => forwardSlots({ tz, firstOpen: firstOpen.value, cadence: c, windowHours: win }, from, n);
        const placed = onlyPicks ? placeAfterOpened(plan, library, after, at) : null;
        if (onlyPicks && !placed) return void (writePending(ctx, season.id, unfinished ? typed : null), ctx.live(v) && fail(TEXT.noSlotsLeft));
        const slotAt = (position: number) => placed?.get(position) ?? slots[position - 1];
        // Nothing is replaced or removed once a player has an input for it (AC-22): checked before any write.
        // A refusal writes nothing, so the record goes, unless an earlier save of the schedule is still unfinished.
        const refused = (sentence: string) => void (writePending(ctx, season.id, unfinished ? typed : null), ctx.live(v) && fail(sentence));
        for (const id of [...plan.replace.map((r) => r.id), ...plan.remove]) {
          const s = await a.poolStatus(id);
          const title = puzzles.find((p) => p.id === id)?.title ?? '';
          if (isRefusal(s)) return refused(messageFor(s.code));
          if (s.claimed > 0) return refused(`${title}: ${CODE_MESSAGES.already_claimed}`);
        }
        // The mark goes in just before the first write, so a failure before it leaves no mark (review R2.F1-1).
        if (changed) {
          typed[UNFINISHED] = onlyPicks ? PICKS_ONLY : true;
          // The fields as pressed go with a picks-only mark (review R3.3-2).
          picksFields = onlyPicks ? fields : null;
          if (picksFields !== null) typed[PICKS_FIELDS] = picksFields;
          else delete typed[PICKS_FIELDS];
          writePending(ctx, season.id, typed);
          started = true;
        }
        await a.updateSeason(season.id, { name: cleanSeason, cadence: c, ai_policy: ai, ai_note: noteText === '' ? null : noteText, show_times: showTimes.checked });
        for (const id of [...plan.replace.map((r) => r.id), ...plan.remove]) {
          const r = await a.resetPool(id);
          if (isRefusal(r)) throw new ApiError(r.code, r.code);
        }
        for (const id of plan.remove) await a.deletePuzzle(id);
        const current = new Map([...plan.keep, ...plan.replace].map((r) => [r.id, library.find((p) => p.id === r.id)?.position ?? 0]));
        const target = new Map([...plan.keep, ...plan.replace].map((r) => [r.id, r.position]));
        for (const [id, position] of planMoves(current, target)) await a.updatePuzzle(id, { position });
        for (const r of plan.replace) {
          const p = puzzleByKey(r.key);
          await a.updatePuzzle(r.id, { kind: 'library', puzzle_key: r.key, title: p?.title ?? r.key, stages: p?.stages.length ?? 2, ...slotAt(r.position) });
        }
        if (changed)
          for (const r of plan.keep) {
            // A kept puzzle that has opened is not in `placed` and keeps its stored times (TR-tps-10).
            if (onlyPicks && !placed?.has(r.position)) continue;
            await a.updatePuzzle(r.id, slotAt(r.position));
          }
        await a.insertPuzzles(
          plan.add.map((r) => {
            const p = puzzleByKey(r.key);
            return { season_id: season.id, position: r.position, kind: 'library' as const, puzzle_key: r.key, title: p?.title ?? r.key, stages: p?.stages.length ?? 2, ...slotAt(r.position) };
          }),
        );
        // The zone last (review R2.1-1): the instants are what players get, and a zone saved without them would make
        // the form read the old instants in the new zone after a reload.
        // Written only when it changed, and then under its current name (AC-60 (d)); the select offers only those.
        if (tz !== groupZone || keep !== group.retention_days) await a.updateGroup(group.id, tz !== groupZone ? { tz: currentZoneName(tz), retention_days: keep } : { retention_days: keep });
        // Every write of the schedule is done: a failure from here on (the read before the inputs) marks nothing.
        finished = true;
        unfinished = false;
        unfinishedPicks = false;
        picksFields = null;
        delete typed[UNFINISHED];
        delete typed[PICKS_FIELDS];
        writePending(ctx, season.id, null);
        if (!ctx.live(v)) return;
        // AC-22: every library puzzle of the season gets up to max_players inputs.
        status.textContent = TEXT.preparing;
        const now = await a.puzzles([season.id]);
        const made = await topUp(a, now.filter((p) => p.kind === 'library').map((p) => p.id), group.max_players, () => pg === ctx.personGen(), ctx.random);
        // What was typed while the save ran is kept (review R2.F1-2); the fields that were saved show the stored values.
        // When the opened puzzles kept their place ahead of the order set (review R3.3-1), the page says so.
        const said = [TEXT.saved, ...(ordered.join(',') !== keys.join(',') ? [TEXT.openedFirst] : []), ...(made.failed ? [TEXT.retryFailed] : [])].join(' ');
        if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, said, { carry: () => typedSince(pressed) });
      } catch (err) {
        // Drawn again from the database, with what the organiser typed, so the next save plans from what is stored
        // (review R2.1-1): the form as pressed, the mark of an unfinished schedule (R2.3-1), and what was typed since
        // (R2.3-3), taken when the database has been read.
        if (!ctx.live(v)) return;
        unfinished = finished ? false : wasUnfinished || (changed && started);
        unfinishedPicks = unfinished && typed[UNFINISHED] === PICKS_ONLY;
        if (!unfinished) delete typed[UNFINISHED];
        if (!unfinishedPicks) {
          picksFields = null;
          delete typed[PICKS_FIELDS];
        }
        const sentence = errorSentence(err);
        void showSetup(ctx, v, a, group.id, season.id, sentence, {
          carry: () => ({ ...typed, ...carryForSave() }),
          onLoadFail: () => {
            stale = true;
            fail(sentence);
          },
        });
      }
    })();
  });

  // ---- each puzzle's own times (AC-21) ----
  const times = h('section', { 'aria-labelledby': 'times-heading' }, h('h3', { id: 'times-heading' }, 'Puzzles and their times'));
  if (puzzles.length === 0) times.append(h('p', {}, TEXT.noPuzzlesYet));
  const tzShown = validZone(group.tz) ? group.tz : 'UTC';
  for (const p of puzzles) {
    const open = h('input', { id: `times-open-${p.position}`, 'data-carry': `open-${p.id}`, type: 'datetime-local', value: localText(tzShown, p.open_at) });
    const close = h('input', { id: `times-close-${p.position}`, 'data-carry': `close-${p.id}`, type: 'datetime-local', value: localText(tzShown, p.close_at) });
    const rowStatus = h('p', { id: `times-status-${p.position}`, role: 'status', 'aria-live': 'polite' });
    const button = h('button', { type: 'button' }, `Save times for ${p.title}`);
    button.addEventListener('click', () => {
      // A field left as drawn keeps its stored instant: its text cannot tell the two instants of a repeated autumn hour
      // apart (review R2.F1-3).
      const o = open.value === open.defaultValue ? p.open_at : localToIso(tzShown, open.value);
      const cl = close.value === close.defaultValue ? p.close_at : localToIso(tzShown, close.value);
      if (!o || !cl) {
        rowStatus.textContent = messageFor('bad_first_open');
        return;
      }
      button.disabled = true;
      if (stale) return readFirst((sentence) => {
        rowStatus.textContent = sentence;
        button.disabled = false;
      });
      void (async () => {
        try {
          await a.updatePuzzle(p.id, { open_at: o, close_at: cl });
          const done = `${p.title}: ${TEXT.timesSaved}`;
          if (ctx.live(v))
            void showSetup(ctx, v, a, group.id, season.id, done, {
              // The rest of what the organiser typed stays (review R2.1-3), taken when the database has been read
              // (R2.3-3); this puzzle's times are now the stored ones.
              carry: () => {
                const keepTyped = rowCarry();
                delete keepTyped[`open-${p.id}`];
                delete keepTyped[`close-${p.id}`];
                return keepTyped;
              },
              onLoadFail: () => {
                stale = true;
                rowStatus.textContent = done;
                button.disabled = false;
              },
            });
        } catch (err) {
          if (!ctx.live(v)) return;
          rowStatus.textContent = errorSentence(err);
          button.disabled = false;
        }
      })();
    });
    times.append(
      h(
        'fieldset',
        { class: 'puzzle-times' },
        h('legend', {}, `${p.position}. ${p.title}`),
        h('p', { class: 'when' }, puzzleStateText(p, group.tz, now)),
        h('label', { for: open.id }, `Opens (${currentZoneName(tzShown)})`),
        open,
        h('label', { for: close.id }, `Closes (${currentZoneName(tzShown)})`),
        close,
        button,
        rowStatus,
      ),
    );
  }

  // ---- inputs (AC-22) ----
  const maxPlayers = h('input', { id: 'setup-max-players', type: 'number', min: limits.maxPlayersMin, max: limits.maxPlayersMax, step: 1, value: group.max_players, inputmode: 'numeric' });
  const more = h('button', { type: 'button' }, 'Make more inputs');
  const moreStatus = h('p', { id: 'inputs-status', role: 'status', 'aria-live': 'polite' });
  more.addEventListener('click', () => {
    const n = Number(maxPlayers.value);
    if (!Number.isInteger(n) || n < limits.maxPlayersMin || n > limits.maxPlayersMax) {
      moreStatus.textContent = messageFor('bad_max_players');
      return;
    }
    more.disabled = true;
    if (stale) return readFirst((sentence) => {
      moreStatus.textContent = sentence;
      more.disabled = false;
    });
    moreStatus.textContent = TEXT.makingMore;
    const pg = ctx.personGen();
    void (async () => {
      try {
        if (n !== group.max_players) await a.updateGroup(group.id, { max_players: n });
        const made = await topUp(a, library.map((p) => p.id), n, () => pg === ctx.personGen(), ctx.random);
        const done = made.failed ? TEXT.retryFailed : '';
        if (ctx.live(v))
          void showSetup(ctx, v, a, group.id, season.id, done, {
            carry: () => {
              const keepTyped = rowCarry();
              delete keepTyped['setup-max-players'];
              return keepTyped;
            },
            onLoadFail: () => {
              stale = true;
              moreStatus.textContent = done || TEXT.readAgainLater;
              more.disabled = false;
            },
          });
      } catch (err) {
        if (!ctx.live(v)) return;
        moreStatus.textContent = errorSentence(err);
        more.disabled = false;
      }
    })();
  });
  const inputs = h(
    'section',
    { 'aria-labelledby': 'inputs-heading' },
    h('h3', { id: 'inputs-heading' }, 'Inputs'),
    h('p', { id: 'inputs-ready' }, inputsReadySentence(counts)),
    h('p', { class: 'hint' }, playersSentence(group.max_players)),
    h('label', { for: 'setup-max-players' }, 'Players allowed (1 to 200)'),
    maxPlayers,
    more,
    moreStatus,
  );

  // What the page drew from the database, then what the organiser had typed and not saved (R2.1-1, R2.1-3).
  const controls = [form, times, inputs].flatMap((box) => [...box.querySelectorAll<Control>('input, select, textarea')]);
  const drawn = new Map(controls.map((el) => [keyOf(el), stateOf(el)]));
  for (const el of controls) if (Object.prototype.hasOwnProperty.call(carry, keyOf(el))) setState(el, carry[keyOf(el)]);
  /** The schedule fields as drawn, carry included (review R3.2-1). */
  const shownFields = JSON.stringify([zone.value, firstOpen.value, chosenCadence(), Number(windowHours.value)]);
  drawOrder();
  function dirty(): Carry {
    const out: Carry = {};
    for (const el of controls) if (stateOf(el) !== drawn.get(keyOf(el))) out[keyOf(el)] = stateOf(el);
    return out;
  }
  /**
   * What was typed, with every schedule control as shown when any of them was changed (R2.2-1) or while a schedule save
   * is unfinished, and then with its mark (R2.3-1).
   */
  function carryForSave(): Carry {
    const out = dirty();
    if (unfinished || Object.keys(out).some((k) => SCHEDULE.test(k))) for (const el of controls) if (SCHEDULE.test(keyOf(el))) out[keyOf(el)] = stateOf(el);
    if (unfinished) out[UNFINISHED] = unfinishedPicks ? PICKS_ONLY : true;
    if (unfinishedPicks && picksFields !== null) out[PICKS_FIELDS] = picksFields;
    return out;
  }
  /** The controls whose state changed since `pressed` was taken: what was typed while a save ran (R2.F1-2). */
  function typedSince(pressed: ReadonlyMap<string, string | boolean>): Carry {
    const out: Carry = {};
    for (const el of controls) if (stateOf(el) !== pressed.get(keyOf(el))) out[keyOf(el)] = stateOf(el);
    return out;
  }
  /** What a row action's redraw carries: what was typed, and an unfinished schedule as shown with its mark (R2.3-1). */
  const rowCarry = () => (unfinished ? carryForSave() : dirty());
  /**
   * A row action after a redraw that could not read the database (R2.3-3): the database is read first, keeping what was
   * typed, and the organiser presses again, so nothing acts on rows that may be gone.
   */
  function readFirst(onFail: (sentence: string) => void): void {
    void showSetup(ctx, v, a, group.id, season.id, TEXT.readAgainRows, { carry: carryForSave, onLoadFail: () => onFail(CODE_MESSAGES.network) });
  }
  label();
  hint();

  ctx.show(
    h('h2', {}, `Set up ${season.name}`),
    h('p', { class: 'role' }, `A season of ${group.name}.`),
    form,
    times,
    inputs,
    backTo(`#/g/${group.id}/season/${season.id}`, 'Open the season page'),
    backTo(`#/g/${group.id}`, `Back to ${group.name}`),
  );
  if (said) setTimeout(() => {
    if (ctx.live(v) && status.isConnected && status.textContent === '') status.textContent = said;
  }, 0);
}
