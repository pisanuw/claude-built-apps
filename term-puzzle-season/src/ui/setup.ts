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
import { CODE_MESSAGES, inputsReadySentence, messageFor, playersSentence, retentionSentence, TEXT } from '../core/messages';
import { planMoves, planSeason } from '../core/plan';
import { AI_POLICIES, isPolicy } from '../core/policy';
import { buildSchedule, localText, localToIso, offsetLabel, validZone, wallAt, wallText, type Cadence } from '../core/schedule';
import { cleanName } from '../core/text';
import { currentZoneName, puzzleStateText } from '../core/zones';
import { LIBRARY, puzzleByKey } from '../engine';
import { ApiError, type Api, type GroupRow, type SeasonPuzzleRow, type SeasonRow } from '../lib/api';
import type { Ctx } from './context';
import { h } from './dom';
import { topUp } from './inputs';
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

export async function showSetup(ctx: Ctx, v: number, a: Api, groupId: string, seasonId: string, said = '', carry: Carry = {}): Promise<void> {
  ctx.show(statusLine(TEXT.loadingSetup));
  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(a, groupId, seasonId);
  } catch {
    if (ctx.live(v)) ctx.show(ctx.retry(TEXT.setupFailed, ctx.render));
    return;
  }
  if (!ctx.live(v)) return;
  if (typeof loaded === 'string' || loaded.group.user_id !== ctx.personId()) {
    ctx.show(alertLine(messageFor(typeof loaded === 'string' ? loaded : 'not_allowed')), backTo('#/', 'Back to your groups'));
    return;
  }
  draw(ctx, v, a, loaded, said, carry);
}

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
  const zones = [...new Set(ctx.zones().map(currentZoneName))];
  for (const z of zones.includes(groupZone) ? zones : [groupZone, ...zones]) zone.append(h('option', { value: z, selected: z === groupZone }, z));
  const zoneHint = h('p', { id: 'setup-zone-hint', class: 'hint' });
  const windowHours = h('input', { id: 'setup-window', type: 'number', min: limits.windowHoursMin, max: limits.windowHoursMax, step: 1, value: initial.window, inputmode: 'numeric' });
  const picks = h('fieldset', { id: 'setup-puzzles' }, h('legend', {}, 'Puzzles from the library, in this order'));
  for (const p of LIBRARY) {
    const id = `setup-puzzle-${p.id}`;
    picks.append(h('div', { class: 'check' }, h('input', { type: 'checkbox', id, value: p.id, checked: initial.keys.includes(p.id) }), h('label', { for: id }, `${p.title} (level ${p.level}): ${p.blurb}`)));
  }
  const policy = h('fieldset', { id: 'setup-ai', tabindex: -1 }, h('legend', {}, 'AI help in this season'), ...AI_POLICIES.map((p) => radio('setup-ai', p.value, p.label, season.ai_policy === p.value)));
  const note = h('textarea', { id: 'setup-ai-note', maxlength: limits.aiNoteMax, rows: 3 });
  note.value = season.ai_note ?? '';
  const showTimes = h('input', { id: 'setup-show-times', type: 'checkbox', checked: season.show_times });
  const retention = h('input', { id: 'setup-retention', type: 'number', min: limits.retentionDaysMin, max: limits.retentionDaysMax, step: 1, value: group.retention_days, inputmode: 'numeric', 'aria-describedby': 'setup-retention-hint' });
  const save = h('button', { id: 'setup-save', type: 'submit', class: 'primary' }, 'Save season');
  const status = h('p', { id: 'setup-status', role: 'status', 'aria-live': 'polite' }, said);

  const chosenPolicy = () => (policy.querySelector('input:checked') as HTMLInputElement | null)?.value ?? null;
  const chosenCadence = (): Cadence => ((cadence.querySelector('input:checked') as HTMLInputElement | null)?.value === 'weekly' ? 'weekly' : 'daily');
  const chosenKeys = () => [...picks.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value);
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
    policy,
    h('label', { for: 'setup-ai-note' }, 'A note for players about AI help (optional, up to 300 characters)'),
    note,
    h('div', { class: 'check' }, showTimes, h('label', { for: 'setup-show-times' }, 'Show when each player solved')),
    h('label', { for: 'setup-retention' }, 'Delete player data N days after the last puzzle closes (N from 7 to 365)'),
    retention,
    h('p', { id: 'setup-retention-hint', class: 'hint' }, retentionSentence(group.retention_days)),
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
    if (!validZone(tz)) return fail(messageFor('bad_zone'));
    const keys = chosenKeys();
    const c = chosenCadence();
    const win = Number(windowHours.value);
    const changed = JSON.stringify([tz, firstOpen.value, c, win, keys]) !== JSON.stringify([initial.tz, initial.first, initial.cadence, initial.window, initial.keys]);
    let slots: { open_at: string; close_at: string }[] = [];
    if (changed && keys.length > 0) {
      const sched = buildSchedule({ tz, firstOpen: firstOpen.value, cadence: c, count: keys.length, windowHours: win });
      if (!sched.ok) return fail(messageFor(sched.error));
      slots = sched.slots;
    }
    save.disabled = true;
    status.textContent = TEXT.saving;
    const pg = ctx.personGen();
    void (async () => {
      try {
        const plan = planSeason(library, keys);
        // Nothing is replaced or removed once a player has an input for it (AC-22): checked before any write.
        for (const id of [...plan.replace.map((r) => r.id), ...plan.remove]) {
          const s = await a.poolStatus(id);
          const title = puzzles.find((p) => p.id === id)?.title ?? '';
          if (isRefusal(s)) return void (ctx.live(v) && fail(messageFor(s.code)));
          if (s.claimed > 0) return void (ctx.live(v) && fail(`${title}: ${CODE_MESSAGES.already_claimed}`));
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
          await a.updatePuzzle(r.id, { kind: 'library', puzzle_key: r.key, title: p?.title ?? r.key, stages: p?.stages.length ?? 2, ...slots[r.position - 1] });
        }
        if (changed) for (const r of plan.keep) await a.updatePuzzle(r.id, slots[r.position - 1]);
        await a.insertPuzzles(
          plan.add.map((r) => {
            const p = puzzleByKey(r.key);
            return { season_id: season.id, position: r.position, kind: 'library' as const, puzzle_key: r.key, title: p?.title ?? r.key, stages: p?.stages.length ?? 2, ...slots[r.position - 1] };
          }),
        );
        // The zone last (review R2.1-1): the instants are what players get, and a zone saved without them would make
        // the form read the old instants in the new zone after a reload.
        // Written only when it changed, and then under its current name (AC-60 (d)); the select offers only those.
        if (tz !== groupZone || keep !== group.retention_days) await a.updateGroup(group.id, tz !== groupZone ? { tz: currentZoneName(tz), retention_days: keep } : { retention_days: keep });
        if (!ctx.live(v)) return;
        // AC-22: every library puzzle of the season gets up to max_players inputs.
        status.textContent = TEXT.preparing;
        const now = await a.puzzles([season.id]);
        const made = await topUp(a, now.filter((p) => p.kind === 'library').map((p) => p.id), group.max_players, () => pg === ctx.personGen(), ctx.random);
        if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, made.failed ? `${TEXT.saved} ${TEXT.retryFailed}` : TEXT.saved);
      } catch (err) {
        // Drawn again from the database, with what the organiser typed, so the next save plans from what is stored
        // (review R2.1-1).
        if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, errorSentence(err), dirty());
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
      const o = localToIso(tzShown, open.value);
      const cl = localToIso(tzShown, close.value);
      if (!o || !cl) {
        rowStatus.textContent = messageFor('bad_first_open');
        return;
      }
      button.disabled = true;
      void (async () => {
        try {
          await a.updatePuzzle(p.id, { open_at: o, close_at: cl });
          // The rest of what the organiser typed stays (review R2.1-3); this puzzle's times are now the stored ones.
          const keepTyped = dirty();
          delete keepTyped[`open-${p.id}`];
          delete keepTyped[`close-${p.id}`];
          if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, `${p.title}: ${TEXT.timesSaved}`, keepTyped);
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
    moreStatus.textContent = TEXT.makingMore;
    const pg = ctx.personGen();
    void (async () => {
      try {
        if (n !== group.max_players) await a.updateGroup(group.id, { max_players: n });
        const made = await topUp(a, library.map((p) => p.id), n, () => pg === ctx.personGen(), ctx.random);
        const keepTyped = dirty();
        delete keepTyped['setup-max-players'];
        if (ctx.live(v)) void showSetup(ctx, v, a, group.id, season.id, made.failed ? TEXT.retryFailed : '', keepTyped);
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
  function dirty(): Carry {
    const out: Carry = {};
    for (const el of controls) if (stateOf(el) !== drawn.get(keyOf(el))) out[keyOf(el)] = stateOf(el);
    return out;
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
}
