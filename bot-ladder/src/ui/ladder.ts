/**
 * Screens 3 and 4 (SPEC section 4; US-10): the ladder page with its two tabs, "Human bots" and "Agent bots"
 * (AC-60), a bot's page with its recent matches (AC-61), and a match's page, which plays its replay in a viewer of
 * its own without signing in for a public ladder and says "Not found" and nothing else to a non-member of a class
 * ladder (AC-62). A class ladder's standings use the same table (src/ui/classes.ts).
 *
 * Routes: `#/ladder` (Human bots), `#/ladder/agent`, `#/bot/<ladder id>/<bot id>`, `#/match/<ladder id>/<match id>`,
 * and `#/match/<ladder id>/<match id>/<bot id>` from a bot's list (R5.1-5).
 * Every string a person wrote goes in as text (AC-85).
 */
import { wilson } from '../core/rating.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { resimulate, type Replay } from '../core/replay.ts';
import type { LadderMatch, LadderStore, Standing, Track } from '../lib/ladder.ts';
import { isLocked } from '../lib/moderation.ts';
import type { BotStore } from '../lib/store.ts';
import type { Person } from './account.ts';
import { askInPage, el, retryBox, when } from './dom.ts';
import { Viewer, type ViewerDeps } from './viewer.ts';

export const LOADING_STANDINGS = 'Loading the standings...';
export const NO_ENTRIES = 'No bots have been entered yet.';
/** The empty standings' way on (AC-77): where a bot is entered. */
export const HOW_TO_ENTER = 'To enter one, save your bot, then use Enter on My bots.';
export const COULD_NOT_LOAD_STANDINGS = 'Could not load the standings.';
export const NO_LONGER_KEPT = 'This replay is no longer kept.';
export const TOO_LARGE = 'This replay was too large to keep';
export const NOT_FOUND = 'Not found';
export const NO_LADDER_HERE = 'The ladders need the live site: this preview has no database.';
export const SELF_DECLARED = 'self-declared';
export const ALLOW_NEW = 'Allow a new one';
/** The admin's removal of a bot's name, on the bot's page and in the admin panel: not a rename of one's own bot. */
export const REMOVE_NAME_ADMIN = 'Remove name (admin)';
/** The yes of its question. */
export const REMOVE_NAME = 'Remove name';

/** The question before an admin removes a bot's name, asked in the page (askInPage). */
export function removeNameQuestion(name: string): string {
  return `Remove the name "${name}"? It becomes "Renamed bot" and its owner cannot choose another until you allow a new one.`;
}

/** ". <note>" for a line that ends with its own full stop: the hub's notes end with one, which is not doubled (R5.2-2, R5.3-3 (1)). */
export function noteTail(note: string | null | undefined, label = ''): string {
  return note ? `. ${label}${note.replace(/\.+$/, '')}` : '';
}

export interface PageCtx {
  ladder: LadderStore | null;
  person: Person | null;
  /** True while this page is still the one shown for the same person (an answer after that is dropped). */
  live: () => boolean;
  viewer?: Pick<ViewerDeps, 'readToken' | 'raf' | 'cancelRaf'>;
  /** Called with a viewer this page mounted, so the app can dispose of it when the page goes. */
  ownViewer?: (v: Viewer) => void;
  /** Asks before a teacher's or an admin's removal (the app's confirm); a bot's name is asked about in the page. */
  confirm?: (text: string) => boolean;
  /** The signed-in person's own bots (null signed out): a bot's page offers its owner a rename. */
  bots?: BotStore | null;
  /** Called after the owner renamed a bot on its page, so the editor holding that bot shows the new name. */
  renamedBot?: (botId: string, name: string) => void;
}

export function mapName(id: string): string {
  return MAP_FILES.find((m) => m.id === id)?.name ?? id;
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** "50% (31% to 69%)", the win rate with its 95% Wilson interval (AC-58, AC-60); "No games yet" with none. */
export function winRate(s: Pick<Standing, 'wins' | 'draws' | 'losses'>): string {
  const games = s.wins + s.draws + s.losses;
  const w = wilson(s.wins, games);
  if (!w) return 'No games yet';
  return `${pct(s.wins / games)} (${pct(w.low)} to ${pct(w.high)})`;
}

export function whoOf(handle: string | null, house: boolean): string {
  if (house) return 'House bot';
  return handle ?? '(no display name)';
}

export interface StandingsOptions {
  ladderId: string;
  /** Agent bots show their note with the label "self-declared" (AC-70). */
  agent: boolean;
  /** Extra cells for a row (the teacher's and the admin's controls). */
  extra?: (row: Standing) => HTMLElement | null;
  extraHeading?: string;
  /** Called instead of the failure state when the database says "Not found" (a class ladder's non-member). */
  onNotFound?: () => void;
  /** What the failure state's Retry does instead of reading the standings again (the admin's whole entries box, R5.2-3 (7)). */
  onRetry?: () => void;
}

/** "1 win", "0 wins", "2 losses" (Manager's minor (e) of m6b). */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** The standings table (AC-60): rank, handle, bot name, rating, wins, draws, losses, win rate with its interval, rounds. */
export function standingsTable(rows: Standing[], o: StandingsOptions): HTMLTableElement {
  const head = ['Rank', 'Display name', 'Bot', 'Rating', 'Wins', 'Draws', 'Losses', 'Win rate (95% interval)', 'Rounds', ...(o.agent ? ['Note'] : []), ...(o.extra ? [o.extraHeading ?? ''] : [])];
  const table = el('table', { class: 'standings' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))));
  const body = el('tbody');
  for (const r of rows) {
    const bot = el('td', { class: 'bot-cell' }, el('a', { href: `#/bot/${o.ladderId}/${r.botId}`, class: 'bot-link' }, r.botName), ` v${r.version}`);
    if (r.status === 'pending') bot.append(' ', el('span', { class: 'muted' }, '(new: plays in the next round)'));
    const cells: (HTMLElement | string)[] = [
      el('td', {}, String(r.rank)),
      el('td', { class: 'handle-cell' }, whoOf(r.handle, r.house)),
      bot,
      el('td', {}, String(Math.round(r.rating))),
      el('td', {}, String(r.wins)),
      el('td', {}, String(r.draws)),
      el('td', {}, String(r.losses)),
      el('td', {}, winRate(r)),
      el('td', {}, String(r.rounds)),
    ];
    if (o.agent) cells.push(el('td', { class: 'note-cell' }, ...(r.agentNote ? [r.agentNote, ' ', el('span', { class: 'badge' }, SELF_DECLARED)] : r.house ? [] : [el('span', { class: 'muted' }, 'No note')])));
    if (o.extra) cells.push(el('td', {}, o.extra(r) ?? ''));
    body.append(el('tr', { 'data-entry': r.entryId }, ...cells));
  }
  table.append(body);
  return el('div', { class: 'table-wrap' }, table) as unknown as HTMLTableElement;
}

/** Shows a ladder's standings in `box`, with the loading, empty and failing states of AC-60. */
export async function loadStandings(box: HTMLElement, ctx: PageCtx, ladder: { kind: 'public'; track: Track } | { kind: 'class'; id: string }, o: StandingsOptions): Promise<Standing[] | null> {
  box.replaceChildren(el('p', { role: 'status', class: 'loading' }, LOADING_STANDINGS));
  if (!ctx.ladder) {
    box.replaceChildren(el('p', {}, NO_LADDER_HERE));
    return null;
  }
  const r = await ctx.ladder.standings(ladder);
  if (!ctx.live()) return null;
  if (!r.ok && r.message === NOT_FOUND && o.onNotFound) {
    o.onNotFound();
    return null;
  }
  if (!r.ok) {
    retryBox(box, `${COULD_NOT_LOAD_STANDINGS} ${r.message}`, o.onRetry ?? (() => void loadStandings(box, ctx, ladder, o)));
    return null;
  }
  const entered = r.value.filter((s) => !s.house);
  const howTo = () => el('p', { class: 'empty' }, NO_ENTRIES, ' ', HOW_TO_ENTER.replace(/My bots\.$/, ''), el('a', { href: '#/my-bots' }, 'My bots'), '.');
  box.replaceChildren(...(entered.length === 0 ? [howTo()] : []), standingsTable(r.value, o));
  return r.value;
}

/** `#/ladder` and `#/ladder/agent` (AC-60): the two public ladders, readable signed out. */
export function mountLadderPage(root: HTMLElement, ctx: PageCtx, track: Track): void {
  const tabs = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Tracks' });
  const box = el('div', { id: 'standings', role: 'tabpanel' });
  for (const [t, label] of [['human', 'Human bots'], ['agent', 'Agent bots']] as const) {
    const a = el('a', { href: t === 'human' ? '#/ladder' : '#/ladder/agent', role: 'tab', id: `tab-${t}`, 'aria-selected': String(t === track), class: t === track ? 'tab current' : 'tab' }, label);
    tabs.append(a);
  }
  box.setAttribute('aria-labelledby', `tab-${track}`);
  root.replaceChildren(
    el(
      'section',
      { class: 'pane ladder', 'aria-labelledby': 'ladder-heading' },
      el('h2', { id: 'ladder-heading' }, 'Ladder'),
      el('p', {}, 'The server plays every bot entered here against the others and the house bots, on all three maps, and keeps the ratings. ', el('a', { href: '#/classes' }, 'Classes'), ' have ladders of their own. ', el('a', { href: '#/agent' }, 'Give this to your coding agent'), '.'),
      tabs,
      box,
    ),
  );
  void (async () => {
    box.replaceChildren(el('p', { role: 'status', class: 'loading' }, LOADING_STANDINGS));
    if (!ctx.ladder) {
      box.replaceChildren(el('p', {}, NO_LADDER_HERE));
      return;
    }
    const lads = await ctx.ladder.publicLadders();
    if (!ctx.live()) return;
    const id = lads.ok ? lads.value.find((l) => l.track === track)?.id : undefined;
    if (!id) {
      retryBox(box, `${COULD_NOT_LOAD_STANDINGS} ${lads.ok ? 'The ladder was not found.' : lads.message}`, () => mountLadderPage(root, ctx, track));
      return;
    }
    await loadStandings(box, ctx, { kind: 'public', track }, { ladderId: id, agent: track === 'agent' });
  })();
}

/** This bot's result in a match: "Won", "Lost" or "Draw", with the forfeit when there was one. */
export function resultFor(m: LadderMatch, botId: string): string {
  const side = m.aBotId === botId ? 'a' : 'b';
  const base = m.winner === 'draw' ? 'Draw' : m.winner === side ? 'Won' : 'Lost';
  if (m.forfeit === 'both') return `${base} (both forfeited)`;
  if (m.forfeit === side) return `${base} (forfeited)`;
  if (m.forfeit) return `${base} (the other bot forfeited)`;
  return base;
}

/** What the match list offers for a match's replay (AC-61): "Watch", or the sentence for a mark or a removed replay. */
export function replayCell(m: LadderMatch, ladderId: string, botId?: string): HTMLElement {
  if (m.tooLarge) return el('span', { class: 'replay-gone' }, TOO_LARGE);
  // The link carries a bot of the match, so its page reads that bot's list and finds the match also when it is older
  // than the ladder's newest 500 (R5.1-5).
  if (m.hasReplay) return el('a', { href: `#/match/${ladderId}/${m.matchId}/${botId ?? m.aBotId}`, class: 'watch' }, 'Watch');
  return el('span', { class: 'replay-gone' }, NO_LONGER_KEPT);
}

/** One side of a match as the replay has it: player A or player B (R5.1-2). */
export interface Player {
  bot: string;
  botId: string;
  /** "Ann", "House bot" or "(no display name)". */
  who: string;
}

/**
 * A bot's name as a link to its page in that ladder, with the rest of its label ("Annbot" linked, then " (Ann)").
 * Every list that names a bot links it, so an admin reaches its page by clicks also when the row has no replay to
 * watch (AC-72; Manager's re-check at 9608ea4).
 */
export function botLink(ladderId: string, p: Player, withWho = true): HTMLElement {
  const a = el('a', { href: `#/bot/${ladderId}/${p.botId}`, class: 'bot-link' }, p.bot);
  return withWho ? el('span', { class: 'bot-label' }, a, labelOf(p).slice(p.bot.length)) : a;
}

/** "Annbot (Ann)", "Rusher (House bot)" or "Annbot (no display name)". */
export function labelOf(p: Player): string {
  return p.who.startsWith('(') ? `${p.bot} ${p.who}` : `${p.bot} (${p.who})`;
}

/** The match's two sides in the replay's order, player A first (the record's `a` played A when `aSideFirst`). */
export function playersOf(m: LadderMatch): [Player, Player] {
  const a: Player = { bot: m.aBot, botId: m.aBotId, who: whoOf(m.aHandle, m.aHouse) };
  const b: Player = { bot: m.bBot, botId: m.bBotId, who: whoOf(m.bHandle, m.bHouse) };
  return m.aSideFirst ? [a, b] : [b, a];
}

/** "Player A" or "Player B": the side a bot played in a match. */
export function sideOf(m: LadderMatch, botId: string): string {
  return playersOf(m)[0].botId === botId ? 'Player A' : 'Player B';
}

/**
 * A round's name in a match list: the time its first listed match was played, which tells one round from the
 * next (a round's id said nothing to a visitor; Manager's minor (c) of acceptance/m5.md).
 */
export function roundNames(ms: LadderMatch[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const m of ms) {
    const t = first.get(m.roundId);
    if (t === undefined || m.createdAt < t) first.set(m.roundId, m.createdAt);
  }
  return new Map([...first].map(([id, t]) => [id, `Round of ${when(t)}`]));
}

/** The recent matches of a bot (AC-61: opponent, map, result, round, date), with the side it played. */
export function matchesTable(ms: LadderMatch[], ladderId: string, botId: string): HTMLElement {
  // "Played as": the side this page's bot played, not the opponent's (Manager's minor (e)).
  const head = ['Opponent', 'Played as', 'Map', 'Result', 'Round', 'Date', 'Replay'];
  const rounds = roundNames(ms);
  const body = el('tbody');
  for (const m of ms) {
    const opp = playersOf(m).find((x) => x.botId !== botId) ?? playersOf(m)[1];
    body.append(
      el(
        'tr',
        { 'data-match': m.matchId },
        el('td', {}, botLink(ladderId, opp)),
        el('td', {}, sideOf(m, botId)),
        el('td', {}, mapName(m.mapId)),
        el('td', {}, resultFor(m, botId)),
        el('td', { 'data-round': m.roundId }, rounds.get(m.roundId) ?? ''),
        el('td', {}, when(m.createdAt)),
        el('td', {}, replayCell(m, ladderId, botId)),
      ),
    );
  }
  return el('div', { class: 'table-wrap' }, el('table', { class: 'matches' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))), body));
}

/** Says "Not found" and nothing else (AC-62). */
function notFound(root: HTMLElement): void {
  root.replaceChildren(el('section', { class: 'pane', id: 'not-found' }, el('h2', {}, NOT_FOUND)));
}

/** Finds the standings row of a bot in a ladder: the public ladders by their track, a class ladder by its id. */
async function findRow(ctx: PageCtx, ladderId: string, botId: string): Promise<{ ok: true; row: Standing | null; agent: boolean } | { ok: false; message: string }> {
  const store = ctx.ladder!;
  const lads = await store.publicLadders();
  if (!lads.ok) return lads;
  const pub = lads.value.find((l) => l.id === ladderId);
  if (pub) {
    const s = await store.standings({ kind: 'public', track: pub.track });
    return s.ok ? { ok: true, row: s.value.find((r) => r.botId === botId) ?? null, agent: pub.track === 'agent' } : s;
  }
  // A class ladder: signed out there is nothing to show (its functions need a member, AC-62).
  if (!ctx.person) return { ok: false, message: NOT_FOUND };
  const s = await store.standings({ kind: 'class', id: ladderId });
  return s.ok ? { ok: true, row: s.value.find((r) => r.botId === botId) ?? null, agent: false } : s;
}

/**
 * An admin's action on a bot's page (AC-72; R5.2-1): "Remove name (admin)", or "Allow a new one" when its name is
 * locked, for a person's bot. The page exists for every bot with a match, and every place a bot's name shows links
 * to it, so a name stays in reach also after the bot left the standings and the ladder's newest 500 matches. The
 * question is asked in the page (askInPage), since in-app browsers answer `window.confirm` "no" at once. On the
 * admin's own bot only "Allow a new one" shows, when its name is locked: removing their own bot's name is never
 * offered (`own`).
 */
async function botAdmin(box: HTMLElement, ctx: PageCtx, botId: string, name: string, again: () => void, focus: boolean, own = false): Promise<void> {
  const store = ctx.ladder;
  if (!ctx.person || !store) return;
  const admin = await store.isAdmin();
  if (!ctx.live() || !admin.ok || !admin.value) return;
  const locks = await store.adminLocks();
  if (!ctx.live()) return;
  // A failed read of the locks offers Retry, as every failure state of the milestone does (R5.3-3 (2)).
  if (!locks.ok) return retryBox(box, `Could not read what an admin removed. ${locks.message}`, () => void botAdmin(box, ctx, botId, name, again, focus, own));
  const locked = locks.value.some((l) => l.kind === 'bot_name' && l.targetId === botId);
  if (own && !locked) return void box.replaceChildren();
  const label = locked ? ALLOW_NEW : REMOVE_NAME_ADMIN;
  const b = el('button', { type: 'button', id: 'bot-admin-name', class: locked ? 'allow-new' : 'hide', 'data-kind': 'bot_name', 'aria-label': `${label}: ${name}` }, label);
  const status = el('p', { id: 'bot-admin-status', role: 'status' });
  const act = () => {
    b.disabled = true;
    void (locked ? store.adminUnlock('bot_name', botId) : store.adminHide('bot_name', botId)).then((r) => {
      if (!ctx.live()) return;
      if (r.ok) return again();
      b.disabled = false;
      status.textContent = r.message;
    });
  };
  const ask = el('div', { id: 'bot-admin-ask' });
  // Only the question's yes removes the name: a removal that locks is never made without it (R5.3-3 (3)).
  if (locked) b.addEventListener('click', act);
  else askInPage({ trigger: b, box: ask, question: removeNameQuestion(name), yes: REMOVE_NAME, yesName: `${REMOVE_NAME}: ${name}`, onYes: act });
  box.replaceChildren(el('p', {}, 'HintWise admin: ', b), ask, status);
  if (focus) b.focus();
}

/**
 * The owner's rename on their own bot's page, as on My bots: the same store call and name rules, and a name an admin
 * removed is refused in the database's words beside the field (AC-94).
 */
function ownRename(box: HTMLElement, ctx: PageCtx, store: BotStore, botId: string, name: string, heading: HTMLElement): void {
  const field = el('input', { type: 'text', id: 'bot-rename-name', maxlength: '40', 'aria-describedby': 'bot-rename-error' });
  field.value = name;
  const label = el('label', { for: 'bot-rename-name', class: 'inline' }, `New name for ${name}`);
  const btn = el('button', { type: 'button', id: 'bot-rename', class: 'rename', 'aria-label': `Rename: ${name}` }, 'Rename');
  const error = el('p', { class: 'save-error rename-error', role: 'alert', id: 'bot-rename-error' });
  error.hidden = true;
  const status = el('p', { class: 'save-status', id: 'bot-rename-status', role: 'status' });
  btn.addEventListener('click', () => {
    error.hidden = true;
    btn.disabled = true;
    void store.renameBot(botId, field.value).then((r) => {
      if (!ctx.live()) return;
      btn.disabled = false;
      if (r.ok) {
        heading.textContent = r.value;
        field.value = r.value;
        label.textContent = `New name for ${r.value}`;
        btn.setAttribute('aria-label', `Rename: ${r.value}`);
        status.textContent = `Renamed to ${r.value}.`;
        ctx.renamedBot?.(botId, r.value);
      } else if (isLocked(r.message)) {
        error.textContent = `The name of this bot: ${r.message}`;
        error.hidden = false;
      } else status.textContent = r.message;
    });
  });
  box.replaceChildren(el('h3', {}, 'Your bot'), label, el('div', { class: 'bot-row' }, field, btn), error, status);
}

/**
 * What the signed-in person can do on a bot's page: rename it when it is their own (with the bots table's row
 * level security telling, ownBotName), else an admin's action. A failed read offers Retry and shows no admin
 * action, since the bot may be the viewer's own.
 */
async function botControls(ownBox: HTMLElement, adminBox: HTMLElement, ctx: PageCtx, botId: string, name: string, heading: HTMLElement, again: () => void, focus: boolean): Promise<void> {
  const bots = ctx.bots;
  if (!ctx.person || !bots) return botAdmin(adminBox, ctx, botId, name, again, focus);
  const mine = await bots.ownBotName(botId);
  if (!ctx.live()) return;
  if (!mine.ok) return retryBox(ownBox, `Could not read whether this bot is yours. ${mine.message}`, () => void botControls(ownBox, adminBox, ctx, botId, name, heading, again, focus));
  if (mine.value === null) {
    ownBox.replaceChildren();
    return botAdmin(adminBox, ctx, botId, name, again, focus);
  }
  ownRename(ownBox, ctx, bots, botId, mine.value, heading);
  return botAdmin(adminBox, ctx, botId, mine.value, again, focus, true);
}

/** `#/bot/<ladder>/<bot>` (AC-61, AC-65): the bot's row and its recent matches, also after it is withdrawn. */
export function mountBotPage(root: HTMLElement, ctx: PageCtx, ladderId: string, botId: string, focusAdmin = false): void {
  const heading = el('h2', { id: 'bot-heading' }, 'A bot');
  const info = el('div', { id: 'bot-info' });
  const ownBox = el('div', { id: 'bot-own' });
  const adminBox = el('div', { id: 'bot-admin' });
  const box = el('div', { id: 'bot-matches' }, el('p', { role: 'status', class: 'loading' }, 'Loading the matches...'));
  root.replaceChildren(el('section', { class: 'pane', 'aria-labelledby': 'bot-heading' }, heading, info, ownBox, adminBox, el('h3', {}, 'Recent matches'), box));
  if (!ctx.ladder) {
    box.replaceChildren(el('p', {}, NO_LADDER_HERE));
    return;
  }
  const store = ctx.ladder;
  void (async () => {
    const [row, ms] = await Promise.all([findRow(ctx, ladderId, botId), store.matches(ladderId, botId)]);
    if (!ctx.live()) return;
    if ((!ms.ok && ms.message === NOT_FOUND) || (!row.ok && row.message === NOT_FOUND)) return notFound(root);
    if (!ms.ok || !row.ok) {
      retryBox(box, `Could not load this bot. ${!ms.ok ? ms.message : !row.ok ? row.message : ''}`, () => mountBotPage(root, ctx, ladderId, botId));
      return;
    }
    const r = row.row;
    const first = ms.value[0];
    const name = r?.botName ?? (first ? (first.aBotId === botId ? first.aBot : first.bBot) : null);
    if (!name) return notFound(root);
    heading.textContent = name;
    const handle = r ? whoOf(r.handle, r.house) : first ? (first.aBotId === botId ? whoOf(first.aHandle, first.aHouse) : whoOf(first.bHandle, first.bHouse)) : '';
    info.replaceChildren(el('p', {}, `By ${handle}.`));
    if (r) {
      info.append(el('p', {}, `Version ${r.version}, rating ${Math.round(r.rating)}: ${counted(r.wins, 'win', 'wins')}, ${counted(r.draws, 'draw', 'draws')}, ${counted(r.losses, 'loss', 'losses')} in ${r.rounds} ${r.rounds === 1 ? 'round' : 'rounds'}. ${r.wins + r.draws + r.losses ? `Win rate ${winRate(r)}` : 'Win rate: no games yet'}.`));
      if (row.agent && r.agentNote) info.append(el('p', { class: 'agent-note' }, 'Note: ', r.agentNote, ' ', el('span', { class: 'badge' }, SELF_DECLARED)));
      if (!r.house && ctx.person) info.append(el('p', {}, el('a', { href: `#/version/${r.versionId}` }, 'Read its source'), ' (if its owner shares it, or you teach this class).'));
    } else info.append(el('p', { class: 'muted' }, 'Not in the standings now (withdrawn or replaced by a newer version). Its past matches stay here.'));
    box.replaceChildren(ms.value.length ? matchesTable(ms.value, ladderId, botId) : el('p', { class: 'empty' }, 'No matches yet: the next round plays them.'));
    const house = r ? r.house : first ? (first.aBotId === botId ? first.aHouse : first.bHouse) : true;
    if (!house) await botControls(ownBox, adminBox, ctx, botId, name, heading, () => mountBotPage(root, ctx, ladderId, botId, true), focusAdmin);
  })();
}

/**
 * The match in words, for the match page, with which bot was player A and which player B (R5.1-2): "Player A:
 * Rusher (House bot). Player B: Annbot (Ann). On Open field, seed 1: Rusher won on tick 812."
 */
export function matchLine(m: LadderMatch): string {
  const [pa, pb] = playersOf(m);
  const result = m.winner === 'draw' ? 'A draw' : `${m.winner === 'a' ? m.aBot : m.bBot} won`;
  const forfeit = m.forfeit === 'both' ? ', both forfeited' : m.forfeit ? `, ${m.forfeit === 'a' ? m.aBot : m.bBot} forfeited` : '';
  return `Player A: ${labelOf(pa)}. Player B: ${labelOf(pb)}. On ${mapName(m.mapId)}, seed ${m.seed}: ${result} on tick ${m.ticks}${forfeit}.`;
}

/**
 * `#/match/<ladder>/<match>` (AC-61, AC-62). With a bot's id, the match is looked for in that bot's newest 500
 * matches rather than the ladder's (R5.1-5): a bot's page links matches the ladder's 500 may no longer hold.
 */
export function mountMatchPage(root: HTMLElement, ctx: PageCtx, ladderId: string, matchId: string, botId?: string): void {
  const heading = el('h2', { id: 'match-heading' }, 'A match');
  const line = el('p', { id: 'match-line' });
  const box = el('div', { id: 'match-replay' }, el('p', { role: 'status', class: 'loading' }, 'Loading the replay...'));
  root.replaceChildren(el('section', { class: 'pane', 'aria-labelledby': 'match-heading' }, heading, line, box));
  if (!ctx.ladder) {
    box.replaceChildren(el('p', {}, NO_LADDER_HERE));
    return;
  }
  const store = ctx.ladder;
  void (async () => {
    const [ms, rep] = await Promise.all([store.matches(ladderId, botId), store.replay(matchId)]);
    if (!ctx.live()) return;
    if ((!ms.ok && ms.message === NOT_FOUND) || (!rep.ok && rep.message === NOT_FOUND)) return notFound(root);
    if (!rep.ok) {
      retryBox(box, `Could not load the replay. ${rep.message}`, () => mountMatchPage(root, ctx, ladderId, matchId, botId));
      return;
    }
    const m = ms.ok ? ms.value.find((x) => x.matchId === matchId) : undefined;
    if (m) {
      const [pa, pb] = playersOf(m);
      heading.textContent = `${pa.bot} against ${pb.bot}`;
      // The page's ways to each bot's page are controls, not words of the sentence: 44 px boxes (R6b.2-2, D-201).
      line.replaceChildren(matchLine(m), ' ', el('a', { href: `#/bot/${ladderId}/${pa.botId}`, class: 'bot-link' }, pa.bot), ' · ', el('a', { href: `#/bot/${ladderId}/${pb.botId}`, class: 'bot-link' }, pb.bot));
    }
    const a = rep.value;
    if (a.kind === 'gone') return void box.replaceChildren(el('p', { class: 'replay-gone' }, NO_LONGER_KEPT));
    // The mark never opens in the viewer (AC-61, CR-20).
    if (a.kind === 'too-large') return void box.replaceChildren(el('p', { class: 'replay-gone' }, `${TOO_LARGE} (${Math.ceil(a.bytes / 1024)} KB; the limit is 100 KB).`));
    const sim = resimulate(a.replay);
    const viewerBox = el('div', { id: 'match-viewer' });
    box.replaceChildren(viewerBox);
    const viewer = new Viewer(viewerBox, { ...ctx.viewer });
    ctx.ownViewer?.(viewer);
    if (!sim.ok) viewer.setError(sim.reason === 'format' ? 'The replay could not be read.' : sim.message);
    else viewer.show(a.replay as Replay, sim.states);
  })();
}
