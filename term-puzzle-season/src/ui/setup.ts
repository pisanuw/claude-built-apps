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
 *
 * Milestone 5 (AC-45 to AC-49): "Your own puzzles". "Add my own puzzle" reads the organiser's CSV file in the page
 * (`parseUpload`), inserts the season puzzle at the end of the season with the next slot of its stored schedule, and its
 * pool rows with the hashes made here, so no plain answer is sent (D-93 to D-96). An own puzzle joins the order list as
 * `u-<id>` and moves and goes like a library puzzle. Each shows "N of M inputs used" from `pool_status`, "Add more
 * pairs", and "Preview as a player", whose answers come only from the file chosen in this page (D-97).
 */
import limits from '../core/limits.json' with { type: 'json' };
import {
  CODE_MESSAGES,
  inputsReadySentence,
  messageFor,
  ownAddedSentence,
  pairsAddedSentence,
  partialPairsSentence,
  pickedSentence,
  playersSentence,
  repeatsSentence,
  retentionSentence,
  stagesMismatchSentence,
  TEXT,
  unpickedSentence,
  usedSentence,
} from '../core/messages';
import { forwardSlots, isUploadToken, openedFirst, placeAfterOpened, planMoves, planSeason, slotAfterAll, tokenOf, UPLOAD_PREFIX } from '../core/plan';
import { insertUpload, parseUpload, uploadRows, type UploadPair } from '../core/upload';
import { AI_POLICIES, isPolicy } from '../core/policy';
import { buildSchedule, localText, localToIso, offsetLabel, validZone, wallAt, wallText, type Cadence } from '../core/schedule';
import { cleanName, trimWhiteSpace } from '../core/text';
import { currentZoneName, formatInZone, puzzleStateText, sortedZones } from '../core/zones';
import { LIBRARY, puzzleByKey, type LibraryPuzzle } from '../engine';
import { ApiError, type Api, type GroupRow, type SeasonPuzzleRow, type SeasonRow } from '../lib/api';
import type { Ctx } from './context';
import { h, paragraphs } from './dom';
import { topUp } from './inputs';
import { drawSeeds } from '../core/pool';
import { alertLine, backTo, isRefusal, plainStatement, statusLine } from './parts';

const HOUR = 3_600_000;

/** A sentence for a thrown error: a mapped code where there is one, else the general one. */
function errorSentence(e: unknown): string {
  return e instanceof ApiError && e.code !== 'network' ? messageFor(e.code) : CODE_MESSAGES.network;
}

/** A thrown error that is not the database's answer: the request or its reply was lost on the way (D-120). */
export function lostReply(e: unknown): boolean {
  return !(e instanceof ApiError) || e.code === 'network';
}

/**
 * After a lost reply to an own puzzle's insert (D-109, amended by D-120): the puzzle that press may have stored. It is an
 * own puzzle the page did not know, at the place pressed, with the title, the stages and the times pressed, and it holds
 * no pair yet (review R6.1-1, R6.1-6), so a puzzle another tab has filled is never taken. `checked` is false when such a
 * puzzle is there but its pairs could not be read (review R6.2-1): it is then neither taken nor deleted. Null when none
 * is found, or the season could not be read.
 */
export async function findMade(
  a: Api,
  seasonId: string,
  known: readonly SeasonPuzzleRow[],
  want: { position: number; title: string; stages: number; open_at: string; close_at: string },
): Promise<{ id: string; checked: boolean } | null> {
  const same = (x: string, y: string) => Date.parse(x) === Date.parse(y);
  let rows: SeasonPuzzleRow[];
  try {
    rows = await a.puzzles([seasonId]);
  } catch {
    return null;
  }
  const made = rows.find(
    (p) =>
      p.kind === 'upload' &&
      p.position === want.position &&
      p.title === want.title &&
      p.stages === want.stages &&
      same(p.open_at, want.open_at) &&
      same(p.close_at, want.close_at) &&
      !known.some((q) => q.id === p.id),
  );
  if (!made) return null;
  const s = await a.poolStatus(made.id).catch(() => null);
  if (s === null || isRefusal(s)) return { id: made.id, checked: false };
  return s.total === 0 && s.claimed === 0 ? { id: made.id, checked: true } : null;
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
  /** Each own puzzle's inputs from `pool_status` (AC-47). */
  own: { id: string; total: number; claimed: number; next: number }[];
}

async function load(a: Api, groupId: string, seasonId: string): Promise<Loaded | 'not_member' | 'not_allowed'> {
  const group = await a.group(groupId);
  if (!group) return 'not_member';
  const seasons = await a.seasons(groupId);
  const season = seasons.find((s) => s.id === seasonId);
  if (!season) return 'not_member';
  const puzzles = await a.puzzles([seasonId]);
  const counts: Loaded['counts'] = [];
  const own: Loaded['own'] = [];
  for (const p of puzzles) {
    const s = await a.poolStatus(p.id);
    if (isRefusal(s)) return 'not_allowed';
    if (p.kind === 'library') counts.push({ id: p.id, title: p.title, total: s.total });
    else own.push({ id: p.id, total: s.total, claimed: s.claimed, next: s.next_idx ?? s.total });
  }
  return { group, season, puzzles, counts, own };
}

/**
 * The first pair of each own puzzle made in this page, for "Preview as a player" (AC-49): kept only in this page's
 * memory, never sent or stored, and forgotten at a change of person (D-97).
 */
const previews = new Map<string, { input: string; answers: string[] }>();
/** Forgets every preview's pair: called when the person changes (the sign-in test of milestone 5). */
export function forgetPreviews(): void {
  previews.clear();
}
/** How many own puzzles have a pair in memory (for the tests of AC-49 and the change of person). */
export const previewsHeld = (): number => previews.size;

/** A file's text, read in the page (FileReader, as UTF-8). */
function readText(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === 'string' ? r.result : '');
    r.onerror = () => reject(r.error ?? new Error('unreadable'));
    r.readAsText(file);
  });
}

/** Reads and checks a chosen file: its size before reading (2 MB), then `parseUpload`. */
async function readUpload(file: File | undefined): Promise<{ ok: true; stages: 1 | 2; pairs: UploadPair[]; repeats: number } | { ok: false; sentence: string }> {
  if (!file) return { ok: false, sentence: TEXT.chooseFile };
  if (file.size > limits.uploadFileBytesMax) return { ok: false, sentence: TEXT.fileTooBig };
  let text: string;
  try {
    text = await readText(file);
  } catch {
    return { ok: false, sentence: TEXT.fileUnreadable };
  }
  const r = parseUpload(text);
  return r.ok ? r : { ok: false, sentence: r.message };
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
/**
 * Beside a carried order, the ids of the own puzzles the page that made it knew (review R5.1-1). An own puzzle missing
 * from a carried order is one the organiser removed only if that page knew it; one added since (by this page before a
 * reload from the tab's record, by another tab, or before a failed read) is put back at the order's end when the page is
 * drawn, so "Save season" never deletes it unasked. It is no control's key.
 */
export const ORDER_KNEW = '#order-knew';
const ORDER_KEY = 'setup-puzzle-order';

/**
 * The puzzles an order holds: known library keys, and `u-<id>` for an own puzzle of this season (`own`), each once, in
 * the order given (AC-44).
 */
export function orderKeys(value: string, own: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  for (const k of value.split(',')) if ((puzzleByKey(k) || (isUploadToken(k) && own.has(k.slice(UPLOAD_PREFIX.length)))) && !out.includes(k)) out.push(k);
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
  /**
   * A sentence for a status line other than the season's, said once the page is drawn, and the control to focus: an own
   * puzzle's result goes beside the button pressed (review R4.1-3's lesson).
   */
  notice?: { at: string; text: string; focus?: string };
  /**
   * A redraw after "Save season" (Manager's observation 1 at m4): the focus goes back to "Save season" and its sentence
   * is scrolled into the window, instead of the page left at the top with the focus on the body.
   */
  atSave?: boolean;
  /** A sentence beside "Add my own puzzle" once drawn: the file it had chosen is gone with the redraw (review R5.1-3). */
  ownNote?: string;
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
  // After "Save season", its sentence is said as a notice: beside the button, which takes the focus, and in the window.
  const atSave = !opts.notice && opts.atSave === true;
  draw(ctx, v, a, loaded, atSave ? '' : said, carry ?? {}, atSave ? { at: 'setup-status', text: said, focus: 'setup-save' } : opts.notice, opts.ownNote);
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

/** The controls of "Add my own puzzle", which a redraw after the puzzle is added leaves empty. */
const OWN_FIELDS = ['own-title', 'own-statement', 'own-stages-1', 'own-stages-2'];

function draw(ctx: Ctx, v: number, a: Api, data: Loaded, said: string, carry: Carry, notice?: SetupOptions['notice'], ownNote?: string): void {
  const { group, season, puzzles, counts, own } = data;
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
  // An organiser's own puzzles (milestone 5) are in the order as `u-<id>` (D-93).
  const ownRows = puzzles.filter((p) => p.kind === 'upload');
  const ownIds = new Set(ownRows.map((p) => p.id));
  const tokRows = puzzles.map((p) => ({ id: p.id, position: p.position, puzzle_key: tokenOf(p), open_at: p.open_at }));
  const titleOf = (key: string) => (isUploadToken(key) ? (ownRows.find((p) => tokenOf(p) === key)?.title ?? key) : (puzzleByKey(key)?.title ?? key));
  const first = puzzles[0];
  // The group's zone under its current name (AC-60): shown and compared so, never rewritten only by being shown.
  const groupZone = currentZoneName(group.tz);
  const initial = {
    tz: groupZone,
    first: first ? localText(validZone(group.tz) ? group.tz : 'UTC', first.open_at) : defaultFirstOpen(group.tz, now),
    cadence: (season.cadence === 'weekly' ? 'weekly' : 'daily') as Cadence,
    window: first ? Math.max(1, Math.round((Date.parse(first.close_at) - Date.parse(first.open_at)) / HOUR)) : defaultWindow(season.cadence === 'weekly' ? 'weekly' : 'daily'),
    keys: puzzles.map(tokenOf),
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
  const keysOf = () => orderKeys(order.value, ownIds);
  /** Beside each library puzzle, its place in the season (review R4.1-3): what "Add to the season" did, where it was pressed. */
  const inSeason = new Map<string, HTMLElement>();
  const setOrder = (keys: string[], focus?: { key: string; action: OrderAction }) => {
    order.value = keys.join(',');
    drawOrder(focus);
  };
  const move = (key: string, by: -1 | 1) => {
    const keys = keysOf();
    const i = keys.indexOf(key);
    const j = i + by;
    if (i < 0 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys, { key, action: by < 0 ? 'up' : 'down' });
    picksStatus.textContent = pickedSentence(titleOf(key), j + 1);
  };
  const remove = (key: string) => {
    const keys = keysOf();
    const i = keys.indexOf(key);
    if (i < 0) return;
    keys.splice(i, 1);
    // The focus goes to the next puzzle's row, or the one before, or the list's empty sentence: never to a button, so a
    // second Enter removes nothing more (review R4.1-2).
    const neighbour = keys[Math.min(i, keys.length - 1)];
    setOrder(keys, neighbour ? { key: neighbour, action: 'remove' } : undefined);
    if (!neighbour) noPicks.focus();
    picksStatus.textContent = unpickedSentence(titleOf(key));
  };
  const add = (key: string) => {
    const keys = keysOf();
    const title = titleOf(key);
    // A refusal is said in the list's live region and, without a second announcement, beside the button (R4.1-3).
    const beside = (text: string) => {
      const line = inSeason.get(key);
      if (line) {
        line.textContent = text;
        line.hidden = false;
      }
    };
    if (keys.includes(key)) {
      picksStatus.textContent = CODE_MESSAGES.puzzle_taken;
      return beside(`${CODE_MESSAGES.puzzle_taken} It is puzzle ${keys.indexOf(key) + 1}.`);
    }
    if (keys.length >= limits.puzzlesPerSeasonMax) {
      picksStatus.textContent = CODE_MESSAGES.too_many_puzzles;
      return beside(CODE_MESSAGES.too_many_puzzles);
    }
    setOrder([...keys, key]);
    picksStatus.textContent = pickedSentence(title, keys.length + 1);
  };
  function drawOrder(focus?: { key: string; action: OrderAction }): void {
    const keys = keysOf();
    for (const [key, line] of inSeason) {
      const at = keys.indexOf(key);
      line.textContent = at < 0 ? '' : `In this season: puzzle ${at + 1}.`;
      line.hidden = at < 0;
    }
    orderList.replaceChildren(
      ...keys.map((key, i) => {
        const lib = isUploadToken(key) ? null : (puzzleByKey(key) as LibraryPuzzle);
        const p = { title: titleOf(key) };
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
          h('span', { class: 'order-title', id: `order-title-${key}`, tabindex: -1 }, lib ? `${p.title} (Level ${lib.level})` : `${p.title} (${TEXT.ownInLibrary})`),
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
      const here = h('p', { id: `pick-in-${p.id}`, class: 'in-season', hidden: true });
      inSeason.set(p.id, here);
      list.append(
        h(
          'li',
          { class: 'library-item', 'data-key': p.id },
          h('h6', { id: `pick-title-${p.id}` }, p.title),
          h('p', { class: 'level' }, `Level ${p.level}`),
          h('p', {}, p.blurb),
          h('p', { class: 'hint' }, `Practises: ${p.concepts.join(', ')}.`),
          h('p', { class: 'library-buttons' }, addButton, ' ', tryButton),
          here,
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
  // ---- your own puzzles (AC-46 to AC-49) ----
  // "Add my own puzzle" is a form of its own: its controls sit here, beside the library, and belong to `ownForm` (the
  // `form` attribute), which is placed after the season's form, so no form is inside another (D-93).
  const ownForm = h('form', { id: 'upload-form', novalidate: true, 'aria-label': 'Add my own puzzle' });
  const ownTitle = h('input', { id: 'own-title', type: 'text', form: ownForm.id, maxlength: limits.titleMax, autocomplete: 'off' });
  const ownStatement = h('textarea', { id: 'own-statement', form: ownForm.id, maxlength: limits.statementMax, rows: 6, 'aria-describedby': 'own-statement-hint' });
  const ownStages = h(
    'fieldset',
    { id: 'own-stages' },
    h('legend', {}, 'Stages'),
    h('div', { class: 'check' }, h('input', { type: 'radio', id: 'own-stages-1', name: 'own-stages', value: '1', form: ownForm.id, checked: true }), h('label', { for: 'own-stages-1' }, 'One stage: one answer a row')),
    h('div', { class: 'check' }, h('input', { type: 'radio', id: 'own-stages-2', name: 'own-stages', value: '2', form: ownForm.id }), h('label', { for: 'own-stages-2' }, 'Two stages: two answers a row')),
  );
  const ownFile = h('input', { id: 'own-file', type: 'file', form: ownForm.id, accept: '.csv,text/csv,text/plain', 'aria-describedby': 'own-format' });
  const ownSave = h('button', { id: 'own-save', type: 'submit', form: ownForm.id }, 'Add my own puzzle');
  const ownStatus = h('p', { id: 'own-status', role: 'status', 'aria-live': 'polite' });
  /** The sentence of a save of pairs that did not store them all: the error, then which pairs are stored. */
  const pairsOutcome = (r: Awaited<ReturnType<typeof insertUpload>>, pairs: readonly UploadPair[], done: string): string => {
    if (r.ok) return done;
    const why = r.reason === 'failed' && r.error instanceof ApiError && r.error.code !== 'network' ? `${messageFor(r.error.code)} ` : '';
    return `${why}${partialPairsSentence(r.inserted, pairs.length, r.inserted > 0 ? pairs[r.inserted - 1].line : null)}`;
  };
  ownForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (ownSave.disabled) return;
    const say = (sentence: string) => {
      ownStatus.textContent = sentence;
      ownSave.disabled = false;
    };
    // Checked in the page first, as the database checks them.
    const title = cleanName(ownTitle.value, limits.titleMax);
    if (title === null) return say(messageFor('bad_title'));
    const statement = trimWhiteSpace(ownStatement.value);
    if ([...statement].length > limits.statementMax) return say(messageFor('bad_statement'));
    const stages: 1 | 2 = (document.getElementById('own-stages-2') as HTMLInputElement | null)?.checked ? 2 : 1;
    const position = Math.max(0, ...puzzles.map((p) => p.position)) + 1;
    if (puzzles.length >= limits.puzzlesPerSeasonMax || position > limits.puzzlesPerSeasonMax) return say(CODE_MESSAGES.too_many_puzzles);
    if (!validZone(group.tz)) return say(messageFor('bad_zone'));
    // The next slot of the schedule as stored, after every puzzle of the season and after now (D-96). A stored window out
    // of range (puzzle 1 held open by hand for more than 720 hours) gives way to the cadence's own (review R5.1-7 (b)).
    const win = initial.window >= limits.windowHoursMin && initial.window <= limits.windowHoursMax ? initial.window : defaultWindow(initial.cadence);
    const slot = slotAfterAll({ tz: group.tz, firstOpen: initial.first, cadence: initial.cadence, windowHours: win }, puzzles, ctx.now());
    if (!slot) return say(TEXT.noSlotsLeft);
    ownSave.disabled = true;
    if (stale) return readFirst(say);
    ownStatus.textContent = TEXT.savingOwn;
    const pg = ctx.personGen();
    void (async () => {
      const file = await readUpload(ownFile.files?.[0]);
      if (!ctx.live(v)) return;
      if (!file.ok) return say(file.sentence);
      if (file.stages !== stages) return say(stagesMismatchSentence(file.stages, stages));
      /** No puzzle of this press is stored, or none could be found: the page is read again with the reason. */
      const lostInsert = (err: unknown, then: string = TEXT.chooseFileAgain): void => {
        if (!ctx.live(v)) return;
        // Or another tab took the place (review R5.1-6 (a)): the page is read again, so such a puzzle shows, and the next
        // press numbers from what is stored. What was typed stays.
        const sentence = `${errorSentence(err)} ${then}`;
        void showSetup(ctx, v, a, group.id, season.id, '', {
          carry: rowCarry,
          notice: { at: 'own-status', text: sentence, focus: 'own-save' },
          onLoadFail: () => {
            stale = true;
            say(errorSentence(err));
          },
        });
      };
      /**
       * The hashes are made here; the plain answers are never sent (AC-46). `adopted` is a puzzle found after a lost
       * reply (D-109, D-120): it may be another tab's of the same title at the same place. Either way the press deletes
       * a puzzle only while it is still empty.
       */
      const addPairs = async (id: string, adopted: boolean): Promise<void> => {
        const rows = await uploadRows(id, file.pairs, stages, 0);
        const r = await insertUpload(rows, (batch) => a.insertPool(batch), () => pg === ctx.personGen());
        if (pg !== ctx.personGen()) return;
        // The first pair is what the first player gets: kept for the preview while this page is open (AC-49).
        if (r.inserted > 0) previews.set(id, { input: file.pairs[0].input, answers: [...file.pairs[0].answers] });
        if (r.inserted === 0) {
          // No pair stored (review R5.1-6 (b)): the puzzle just made is taken out again, so no empty puzzle opens for
          // players, and the page says nothing was added; the form and the file stay as they were. This runs also when
          // the organiser has left the page meanwhile (review R5.2-3): only the sentence and the redraw need the view.
          const why = !r.ok && r.reason === 'failed' && r.error instanceof ApiError && r.error.code !== 'network' ? messageFor(r.error.code) : CODE_MESSAGES.network;
          /**
           * Still there: the page is read again, so the organiser sees it (with its inputs) and can add its pairs. `empty`
           * is true only for this press's own puzzle read with no pair, where "with 0 inputs" is known to be true.
           */
          const keep = (empty: boolean): void => {
            if (!ctx.live(v)) return;
            const kept = empty
              ? `${ownAddedSentence(title, position, 0, formatInZone(slot.open_at, group.tz))} ${pairsOutcome(r, file.pairs, '')} ${TEXT.ownEmptyKept}`
              : `${pairsOutcome(r, file.pairs, '')} ${TEXT.ownAdoptedKept}`;
            void showSetup(ctx, v, a, group.id, season.id, '', {
              carry: rowCarry,
              notice: { at: 'own-status', text: kept, focus: 'own-save' },
              onLoadFail: () => {
                stale = true;
                say(kept);
              },
            });
          };
          // Deleted only while it still holds no pair and no claim, read again now, whether this press made it or found
          // it (reviews R6.1-1, R6.1-6, R6.2-2 (a); R5.1-6 (b): no own puzzle opens empty): another tab that found it after
          // its own lost reply may have filled it meanwhile, and then it is kept. Pairs stored between this read and the
          // deletion would still go with it; only a migration could close that (D-120, "What is left").
          const now = await a.poolStatus(id).catch(() => null);
          if (now === null || isRefusal(now) || now.total > 0 || now.claimed > 0) return keep(false);
          try {
            await a.deletePuzzle(id);
          } catch {
            return keep(!adopted);
          }
          if (ctx.live(v)) say(`${why} ${TEXT.ownNothingAdded}`);
          return;
        }
        if (!ctx.live(v)) return;
        // When it opens is said too (review R5.1-7 (a)): the time comes from the stored schedule, not from the form.
        const added = ownAddedSentence(title, position, r.inserted, formatInZone(slot.open_at, group.tz));
        const done = [added, ...(file.repeats > 0 ? [repeatsSentence(file.repeats)] : [])].join(' ');
        const text = r.ok ? done : `${added} ${pairsOutcome(r, file.pairs, done)}`;
        void showSetup(ctx, v, a, group.id, season.id, '', {
          // What was typed stays, but this form is empty again; an order the organiser changed and has not saved gains
          // the new puzzle at its end, as the database has it.
          carry: () => {
            const c = rowCarry();
            for (const k of OWN_FIELDS) delete c[k];
            // A carried order did not know the new puzzle, so the redraw puts it at the end (ORDER_KNEW, R5.1-1).
            return c;
          },
          notice: { at: 'own-status', text, focus: 'own-save' },
          onLoadFail: () => {
            stale = true;
            say(text);
          },
        });
      };
      let id: string;
      try {
        id = await a.insertUploadPuzzle({ season_id: season.id, position, kind: 'upload', title, statement, stages, ...slot });
      } catch (err) {
        // The row may be stored though its answer was lost (review R5.2-2). Only a lost reply can hide one: a refusal the
        // database gave (the place taken, a check) stored nothing, and is said as it is (review R6.1-1, D-120).
        const made = lostReply(err) ? await findMade(a, season.id, puzzles, { position, title, stages, ...slot }) : null;
        if (made !== null && pg === ctx.personGen()) {
          if (made.checked) return void addPairs(made.id, true);
          // Found, but its pairs could not be read (review R6.2-1): neither taken nor deleted; the page is read again
          // and says a puzzle is stored there, so the organiser adds its pairs there instead of making a second one.
          return void lostInsert(err, TEXT.ownAdoptedKept);
        }
        return void lostInsert(err);
      }
      return void addPairs(id, false);
    })();
  });
  const ownList = h('ul', { id: 'own-list', class: 'own-list' });
  for (const row of ownRows) {
    const count = own.find((x) => x.id === row.id) ?? { total: 0, claimed: 0, next: 0 };
    const moreFile = h('input', { id: `own-more-file-${row.id}`, type: 'file', accept: '.csv,text/csv,text/plain' });
    const more = h('button', { type: 'button', id: `own-more-${row.id}`, 'aria-label': `Add more pairs: ${row.title}` }, 'Add more pairs');
    const moreStatus = h('p', { id: `own-more-status-${row.id}`, role: 'status', 'aria-live': 'polite' });
    const box = h('div', { id: `own-preview-box-${row.id}`, class: 'own-preview', hidden: true });
    const preview = h('button', { type: 'button', id: `own-preview-${row.id}`, 'aria-label': `Preview as a player: ${row.title}`, 'aria-expanded': 'false', 'aria-controls': box.id }, 'Preview as a player');
    more.addEventListener('click', () => {
      if (more.disabled) return;
      const say = (sentence: string) => {
        moreStatus.textContent = sentence;
        more.disabled = false;
      };
      more.disabled = true;
      if (stale) return readFirst(say);
      moreStatus.textContent = TEXT.addingPairs;
      const pg = ctx.personGen();
      void (async () => {
        try {
          const file = await readUpload(moreFile.files?.[0]);
          if (!ctx.live(v)) return;
          if (!file.ok) return say(file.sentence);
          if (file.stages !== row.stages) return say(stagesMismatchSentence(file.stages, row.stages));
          // The count and the next index read again now: another tab may have added pairs (AC-48).
          const st = await a.poolStatus(row.id);
          if (!ctx.live(v)) return;
          if (isRefusal(st)) return say(messageFor(st.code));
          if (st.total + file.pairs.length > limits.poolPerPuzzleMax) return say(CODE_MESSAGES.too_many_inputs);
          const rows = await uploadRows(row.id, file.pairs, row.stages === 2 ? 2 : 1, st.next_idx ?? st.total);
          const r = await insertUpload(rows, (batch) => a.insertPool(batch), () => pg === ctx.personGen());
          if (pg !== ctx.personGen()) return;
          // A puzzle that had no input now begins with this file's first pair.
          if (st.total === 0 && r.inserted > 0 && !previews.has(row.id)) previews.set(row.id, { input: file.pairs[0].input, answers: [...file.pairs[0].answers] });
          if (!ctx.live(v)) return;
          const done = [pairsAddedSentence(r.inserted, row.title), ...(file.repeats > 0 ? [repeatsSentence(file.repeats)] : [])].join(' ');
          const text = pairsOutcome(r, file.pairs, done);
          // Nothing stored: the page stays as it is, with the sentence beside the button.
          if (r.inserted === 0) return say(text);
          void showSetup(ctx, v, a, group.id, season.id, '', {
            carry: rowCarry,
            notice: { at: moreStatus.id, text, focus: more.id },
            onLoadFail: () => {
              stale = true;
              say(text);
            },
          });
        } catch (err) {
          if (ctx.live(v)) say(errorSentence(err));
        }
      })();
    });
    preview.addEventListener('click', () => {
      const open = box.hidden;
      box.hidden = !open;
      preview.setAttribute('aria-expanded', String(open));
      if (open) void showPreview(row, box);
    });
    ownList.append(
      h(
        'li',
        { class: 'own-item', 'data-id': row.id },
        h('h5', { id: `own-title-${row.id}`, tabindex: -1 }, row.title),
        h('p', { class: 'hint' }, row.stages === 2 ? 'Two stages' : 'One stage'),
        h('p', { id: `own-used-${row.id}`, class: 'own-used' }, usedSentence(count.claimed, count.total)),
        h('label', { for: moreFile.id }, `More pairs for ${row.title} (a CSV file in the same form)`),
        moreFile,
        h('p', { class: 'library-buttons' }, more, ' ', preview),
        moreStatus,
        box,
      ),
    );
  }
  /**
   * "Preview as a player" (AC-49): the statement as players read it (from the database), and the first pair's input
   * with "Show the answer" from the file chosen in this page. Nothing of the pair is sent or stored; without the file,
   * the organiser may choose it again, and it is read here only.
   */
  async function showPreview(row: SeasonPuzzleRow, box: HTMLElement): Promise<void> {
    box.replaceChildren(statusLine(TEXT.loadingStatement));
    let statement: string;
    try {
      const r = await a.puzzleStatement(row.id);
      if (isRefusal(r)) throw new ApiError(r.code, r.code);
      statement = r.statement ?? '';
    } catch {
      if (!ctx.live(v)) return;
      const again = h('button', { type: 'button' }, 'Try again');
      again.addEventListener('click', () => void showPreview(row, box));
      box.replaceChildren(alertLine(TEXT.statementFailed), again);
      return;
    }
    if (!ctx.live(v)) return;
    const pairBox = h('div', { class: 'own-pair' });
    const drawPair = () => {
      const pair = previews.get(row.id);
      if (!pair) {
        const again = h('input', { id: `own-preview-file-${row.id}`, type: 'file', accept: '.csv,text/csv,text/plain' });
        const note = h('p', { role: 'status', 'aria-live': 'polite' });
        again.addEventListener('change', () => {
          void (async () => {
            const file = await readUpload(again.files?.[0]);
            if (!ctx.live(v)) return;
            if (!file.ok) return void (note.textContent = file.sentence);
            // A file of one stage for a puzzle of two (or the other way) is not this puzzle's file.
            if (file.stages !== row.stages) return void (note.textContent = stagesMismatchSentence(file.stages, row.stages));
            previews.set(row.id, { input: file.pairs[0].input, answers: [...file.pairs[0].answers] });
            drawPair();
          })();
        });
        pairBox.replaceChildren(h('p', { id: `own-preview-need-${row.id}` }, TEXT.needFileAgain), h('label', { for: again.id }, 'Choose the file again (it is read in this page only)'), again, note);
        return;
      }
      const inputId = `own-preview-input-${row.id}`;
      const input = h('textarea', { id: inputId, class: 'try-input', readonly: true, rows: Math.min(8, pair.input.split('\n').length), spellcheck: 'false' });
      input.value = pair.input;
      const answers = h('p', { id: `own-preview-answers-${row.id}`, class: 'try-answers', hidden: true }, ...pair.answers.slice(0, row.stages).map((ans, i) => h('span', { class: 'try-answer' }, `Stage ${i + 1}: ${ans}`)));
      const reveal = h('button', { type: 'button', id: `own-preview-reveal-${row.id}`, 'aria-expanded': 'false', 'aria-controls': answers.id }, TEXT.showAnswer);
      reveal.addEventListener('click', () => {
        answers.hidden = !answers.hidden;
        reveal.setAttribute('aria-expanded', String(!answers.hidden));
        reveal.textContent = answers.hidden ? TEXT.showAnswer : TEXT.hideAnswer;
      });
      pairBox.replaceChildren(h('label', { for: inputId }, 'Input of the first pair'), input, reveal, answers);
    };
    drawPair();
    box.replaceChildren(h('p', { class: 'hint' }, TEXT.previewIntro), h('p', { class: 'try-stage' }, h('strong', {}, row.title)), plainStatement(statement, `own-preview-statement-${row.id}`), pairBox);
  }
  const ownBox = h(
    'section',
    { id: 'setup-own', 'aria-labelledby': 'own-heading' },
    h('h4', { id: 'own-heading' }, TEXT.ownHeading),
    ownRows.length === 0 ? h('p', { class: 'hint' }, TEXT.noOwn) : ownList,
    h(
      'fieldset',
      { id: 'own-add' },
      h('legend', {}, 'Add my own puzzle'),
      h('p', { class: 'hint' }, TEXT.ownIntro),
      h('label', { for: 'own-title' }, 'Title (1 to 80 characters)'),
      ownTitle,
      h('label', { for: 'own-statement' }, 'Statement (up to 4,000 characters)'),
      ownStatement,
      h('p', { id: 'own-statement-hint', class: 'hint' }, TEXT.statementHint),
      ownStages,
      h('label', { for: 'own-file' }, 'CSV file of inputs and answers (UTF-8)'),
      h('p', { id: 'own-format', class: 'hint' }, TEXT.csvFormat),
      // The file, its button and the sentence about it together: a refused file is said beside it (CR-6, AC-46).
      ownFile,
      ownSave,
      ownStatus,
    ),
  );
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
  const chosenKeys = keysOf;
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
    ownBox,
    policy,
    h('label', { for: 'setup-ai-note' }, 'A note for players about AI help (optional, up to 300 characters)'),
    note,
    h('div', { class: 'check' }, showTimes, h('label', { for: 'setup-show-times' }, 'Show when each player solved')),
    h('label', { for: 'setup-retention' }, 'Delete the group\'s player data N days after its last puzzle closes, in any season (N from 7 to 365)'),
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
      void showSetup(ctx, v, a, group.id, season.id, TEXT.readAgain, { carry: carryForSave, onLoadFail: () => fail(CODE_MESSAGES.network), atSave: true, ...fileNote() });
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
        const ordered = onlyPicks ? openedFirst(keys, tokRows, at) : keys;
        const plan = planSeason(tokRows, ordered);
        // Where each puzzle goes when only the picks changed (review R3.1-5): opened ones stay, the rest follow them.
        const after = (from: number, n: number) => forwardSlots({ tz, firstOpen: firstOpen.value, cadence: c, windowHours: win }, from, n);
        const placed = onlyPicks ? placeAfterOpened(plan, puzzles, after, at) : null;
        if (onlyPicks && !placed) return void (writePending(ctx, season.id, unfinished ? typed : null), ctx.live(v) && fail(TEXT.noSlotsLeft));
        const slotAt = (position: number) => placed?.get(position) ?? slots[position - 1];
        // Nothing is replaced or removed once a player has an input for it (AC-22): checked before any write.
        // A refusal writes nothing, so the record goes, unless an earlier save of the schedule is still unfinished.
        const refused = (sentence: string) => void (writePending(ctx, season.id, unfinished ? typed : null), ctx.live(v) && fail(sentence));
        for (const id of [...plan.replace.map((r) => r.id), ...plan.remove]) {
          const s = await a.poolStatus(id);
          const title = puzzles.find((p) => p.id === id)?.title ?? '';
          if (isRefusal(s)) return refused(messageFor(s.code));
          // A puzzle left out is "removed", not "replaced" (Manager's observation 1 at m5).
          if (s.claimed > 0) return refused(`${title}: ${plan.remove.includes(id) ? TEXT.claimedNoRemove : CODE_MESSAGES.already_claimed}`);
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
        const current = new Map([...plan.keep, ...plan.replace].map((r) => [r.id, puzzles.find((p) => p.id === r.id)?.position ?? 0]));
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
        // "Save season" does not save "Add my own puzzle": its title, statement and stages stay (review R5.1-3).
        if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, said, { carry: () => ({ ...ownTyped(), ...typedSince(pressed) }), atSave: true, ...fileNote() });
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
          atSave: true,
          ...fileNote(),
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
              ...fileNote(),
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
            ...fileNote(),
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
  // A file input holds no text to carry (and its value cannot be set): left out.
  const controls = [form, times, inputs].flatMap((box) => [...box.querySelectorAll<Control>('input:not([type="file"]), select, textarea')]);
  const drawn = new Map(controls.map((el) => [keyOf(el), stateOf(el)]));
  for (const el of controls) if (Object.prototype.hasOwnProperty.call(carry, keyOf(el))) setState(el, carry[keyOf(el)]);
  // A carried order keeps out only the own puzzles its page knew; any added since goes at its end (review R5.1-1). A
  // carry without the list (a record from before this round) knew none, so nothing is ever deleted unasked.
  if (Object.prototype.hasOwnProperty.call(carry, ORDER_KEY)) {
    const knew = new Set(String(carry[ORDER_KNEW] ?? '').split(',').filter(Boolean));
    const keys = keysOf();
    for (const p of ownRows) if (!knew.has(p.id) && !keys.includes(tokenOf(p))) keys.push(tokenOf(p));
    order.value = keys.join(',');
  }
  /** The ids of the own puzzles this page's order knows: every own puzzle it drew. */
  const knewNow = ownRows.map((p) => p.id).join(',');
  /** An order carried goes with the own puzzles its page knew (ORDER_KNEW). */
  const withKnew = (out: Carry): Carry => {
    if (Object.prototype.hasOwnProperty.call(out, ORDER_KEY)) out[ORDER_KNEW] = knewNow;
    return out;
  };
  /** The schedule fields as drawn, carry included (review R3.2-1). */
  const shownFields = JSON.stringify([zone.value, firstOpen.value, chosenCadence(), Number(windowHours.value)]);
  drawOrder();
  function dirty(): Carry {
    const out: Carry = {};
    for (const el of controls) if (stateOf(el) !== drawn.get(keyOf(el))) out[keyOf(el)] = stateOf(el);
    return withKnew(out);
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
    return withKnew(out);
  }
  /** The controls whose state changed since `pressed` was taken: what was typed while a save ran (R2.F1-2). */
  function typedSince(pressed: ReadonlyMap<string, string | boolean>): Carry {
    const out: Carry = {};
    for (const el of controls) if (stateOf(el) !== pressed.get(keyOf(el))) out[keyOf(el)] = stateOf(el);
    return withKnew(out);
  }
  /** What was typed under "Add my own puzzle", which "Save season" does not save (review R5.1-3). */
  function ownTyped(): Carry {
    return Object.fromEntries(Object.entries(dirty()).filter(([k]) => OWN_FIELDS.includes(k)));
  }
  /** A redraw loses a file chosen under "Add my own puzzle" (its value cannot be set): the page says so beside it. */
  const fileNote = (): { ownNote?: string } => ((ownFile.files?.length ?? 0) > 0 ? { ownNote: TEXT.chooseFileAgain } : {});
  /** What a row action's redraw carries: what was typed, and an unfinished schedule as shown with its mark (R2.3-1). */
  const rowCarry = () => (unfinished ? carryForSave() : dirty());
  /**
   * A row action after a redraw that could not read the database (R2.3-3): the database is read first, keeping what was
   * typed, and the organiser presses again, so nothing acts on rows that may be gone.
   */
  function readFirst(onFail: (sentence: string) => void): void {
    void showSetup(ctx, v, a, group.id, season.id, TEXT.readAgainRows, { carry: carryForSave, onLoadFail: () => onFail(CODE_MESSAGES.network), ...fileNote() });
  }
  label();
  hint();

  ctx.show(
    h('h2', {}, `Set up ${season.name}`),
    h('p', { class: 'role' }, `A season of ${group.name}.`),
    form,
    ownForm,
    times,
    inputs,
    backTo(`#/g/${group.id}/season/${season.id}`, 'Open the season page'),
    backTo(`#/g/${group.id}`, `Back to ${group.name}`),
  );
  if (said) setTimeout(() => {
    if (ctx.live(v) && status.isConnected && status.textContent === '') status.textContent = said;
  }, 0);
  if (ownNote) setTimeout(() => {
    const el = document.getElementById('own-status');
    if (ctx.live(v) && el && el.textContent === '') el.textContent = ownNote;
  }, 0);
  if (notice) {
    // The focus goes back to the control pressed, drawn anew, and the sentence beside it once the page is on screen.
    if (notice.focus) document.getElementById(notice.focus)?.focus();
    setTimeout(() => {
      const el = document.getElementById(notice.at);
      if (!ctx.live(v) || !el || el.textContent !== '') return;
      el.textContent = notice.text;
      // The focus brought the button into the window; the sentence under it comes too (measured in e2e/m5.spec.ts).
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    }, 0);
  }
}
