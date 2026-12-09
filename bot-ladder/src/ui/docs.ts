/**
 * The in-app docs page, `#/docs` (also `/docs`; AC-79): the full bot API (what `onStart(info)` and `onTick(view,
 * api)` are given, from src/ui/bot-io.ts, and every `api` function), the rules table with every number of
 * `rules.json`, and the `answers`, all generated from those files, so the page cannot drift from the game; and, in a
 * line of its own beside the answers, how strings and JSON spend fuel, with the sizes measured from `limits.json`'s
 * constants (src/lib/fuel-sizes.ts). Every string here comes from those files or is fixed text; nothing a person wrote.
 */
import { API_FUNCTIONS } from '../core/api.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../core/rules.ts';
import { fuelLine } from '../lib/fuel-sizes.ts';
import SIZES from '../lib/fuel-sizes.json';
import { INFO_FIELDS, VIEW_FIELDS, type Field } from './bot-io.ts';
import { el } from './dom.ts';
import { SAMPLE_BOTS } from './samples.ts';

export const cell = (v: unknown) => (v === null || v === undefined ? '-' : Array.isArray(v) ? v.join(', ') || '-' : String(v));

/** The rules table's columns: every key a unit or a building has in rules.json, in this order, with a plain heading. */
export const TABLE_COLUMNS: readonly [string, string][] = [
  ['hp', 'Hit points'],
  ['vision', 'Vision'],
  ['moveTicks', 'Move ticks'],
  ['cost', 'Cost'],
  ['buildTicks', 'Build ticks'],
  ['range', 'Range'],
  ['damage', 'Damage'],
  ['cooldown', 'Cooldown'],
  ['carry', 'Carries'],
  ['mineTicks', 'Mine ticks'],
  ['trainedAt', 'Trained at'],
  ['builtBy', 'Built by'],
  ['trains', 'Trains'],
];

/** The top-level numbers of rules.json, with plain words; each is shown with its key, which the answers use. */
export const LIMITS_LIST: readonly [string, string][] = [
  ['tickCap', 'Ticks a match lasts at most'],
  ['maxUnitsPerPlayer', 'Units a player may have at most'],
  ['startOre', 'Ore at the start'],
  ['startWorkers', 'Workers at the start'],
  ['nodeOre', 'Ore in each node'],
  ['fuelPerTick', 'Fuel units added for each call of onTick (the count carries over)'],
  ['fuelAtLoad', 'Fuel units for loading the source and onStart together'],
  ['overBudgetForfeitTicks', 'Ticks over budget that forfeit a bot'],
  ['memoryLimitBytes', 'Memory a bot may hold, in bytes'],
  ['sandboxMemoryMaxBytes', "Size of each bot's WebAssembly memory, in bytes"],
  ['maxStackBytes', 'Stack a bot may use, in bytes'],
  ['logLinesPerMatch', 'api.log lines kept a match'],
  ['logLineChars', 'Characters kept of each api.log line'],
  ['version', 'Version of the rules file'],
];

/** Plain headings for the answers (their keys stay in rules.json; AC-6). */
export const ANSWER_HEADINGS: Readonly<Record<string, string>> = {
  unitsShareCell: 'Can two units share a cell?',
  walls: 'Walls',
  distance: 'Distance',
  pathfinding: 'How a unit finds its way',
  targeting: 'Which enemy a unit attacks',
  valueAtCap: 'Who wins at the tick cap',
  baseCost: 'What the base costs',
  commandsPerTick: 'Commands a tick',
  tickOrder: 'What happens in a tick',
  matchEnd: 'How a match ends',
  buildings: 'Buildings',
  training: 'Training',
  mining: 'Mining',
  fuel: 'Time (fuel)',
  memory: 'Memory',
  randomness: 'Randomness',
  bigint: 'BigInt',
  codeFromString: 'Making code from a string',
  async: 'Promise, async functions and await',
  hiddenOrders: 'Orders about what a bot cannot see',
};

/** A key not in ANSWER_HEADINGS, in words: "unitsShareCell" reads "Units share cell". */
export function headingOf(key: string): string {
  if (ANSWER_HEADINGS[key]) return ANSWER_HEADINGS[key];
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const mb = (bytes: number) => `${bytes / 1048576} MB`;
const topValue = (k: string): string => {
  const v = (RULES as unknown as Record<string, number>)[k];
  return /Bytes$/.test(k) ? `${v.toLocaleString('en-US')} (${mb(v)})` : v.toLocaleString('en-US');
};

/** An answer as the page shows it: each rules key it names is followed by its value, "overBudgetForfeitTicks (100)". */
export function answerText(text: string): string {
  return LIMITS_LIST.reduce((t, [k]) => t.replace(new RegExp(`\\b${k}\\b`, 'g'), `${k} (${/Bytes$/.test(k) ? mb((RULES as unknown as Record<string, number>)[k]) : topValue(k)})`), text);
}

/** The rules table: one row per unit and building, a cell for every key it has in rules.json (data-key). */
export function rulesTable(): HTMLElement {
  const body = el('tbody');
  for (const [t, cells] of tableRows()) body.append(el('tr', { 'data-thing': t }, el('th', { scope: 'row' }, t), ...cells.map((c, i) => el('td', { 'data-key': TABLE_COLUMNS[i][0] }, c))));
  return el('div', { class: 'table-wrap' }, el('table', { class: 'rules-table' }, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Thing'), ...TABLE_COLUMNS.map(([, h]) => el('th', { scope: 'col' }, h)))), body));
}

const sentence = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;

function fieldList(id: string | null, fields: readonly Field[]): HTMLElement {
  return el(
    'dl',
    id ? { class: 'io-list', id } : { class: 'io-list io-nested' },
    ...fields.flatMap((f) => [
      el('dt', { 'data-field': f.name }, el('code', {}, f.name), ...(f.parts ? [' (', ...f.parts.flatMap((p, i) => [...(i ? [', '] : []), el('code', {}, p)]), ')'] : [])),
      el('dd', {}, sentence(f.doc), ...(f.nested ? [fieldList(null, f.nested)] : [])),
    ]),
  );
}

/** The list above the table, as sentences; the agent file has the same (R6a.2-3). */
export function numberLines(): string[] {
  const r = RULES;
  const f = r.fuelPerTick;
  return [
    `Each player starts with a base, ${r.startWorkers} workers and ${r.startOre} ore. Ore nodes hold ${r.nodeOre} ore each.`,
    `A match lasts at most ${r.tickCap} ticks, with at most ${r.maxUnitsPerPlayer} units a player.`,
    `Each call of onTick gets between ${f} and ${2 * f} units of fuel (the count carries over from the last call); a bot over its budget on ${r.overBudgetForfeitTicks} ticks forfeits. Loading and onStart together get ${r.fuelAtLoad} units.`,
    `Memory: ${mb(r.memoryLimitBytes)} a bot; a bot that passes it forfeits.`,
    `Maps: ${MAP_FILES.map((m) => `${m.name} (${m.width} by ${m.height})`).join(', ')}.`,
  ];
}

/** Each unit and building with its value for every column of TABLE_COLUMNS. */
export function tableRows(): [string, string[]][] {
  const rows: [string, Record<string, unknown>][] = [
    ...UNIT_TYPES.map((t): [string, Record<string, unknown>] => [t, RULES.units[t] as unknown as Record<string, unknown>]),
    ...BUILDING_TYPES.map((t): [string, Record<string, unknown>] => [t, RULES.buildings[t] as unknown as Record<string, unknown>]),
  ];
  return rows.map(([t, v]) => [t, TABLE_COLUMNS.map(([k]) => cell(v[k]))]);
}

/**
 * The sample bots by plan name, each with its blurb, from the same list as the home page's Samples (AC-102 (e)); their
 * code is not shown here, only where to open it.
 */
export function samplesSection(): HTMLElement[] {
  return [
    el('h3', { id: 'docs-samples-heading' }, 'Sample bots'),
    el('p', {}, 'Each is a complete bot, commented on every api call, that you can open in the editor from the Samples list on the ', el('a', { href: '#/' }, 'home page'), ', run, and change.'),
    el('dl', { class: 'samples-docs', id: 'docs-samples' }, ...SAMPLE_BOTS.flatMap((s) => [el('dt', { 'data-sample': s.key }, s.name), el('dd', {}, sentence(s.blurb))])),
  ];
}

/** `#/docs`. */
export function mountDocsPage(root: HTMLElement): void {
  const r = RULES;
  const answers = el('dl', { class: 'answers', id: 'docs-answers' });
  for (const [k, v] of Object.entries(r.answers)) answers.append(el('dt', { 'data-answer': k }, headingOf(k)), el('dd', {}, answerText(String(v))));
  const api = el('dl', { class: 'api-list', id: 'docs-api' });
  for (const f of API_FUNCTIONS) api.append(el('dt', {}, el('code', {}, f.signature)), el('dd', {}, f.doc));
  const limits = el('dl', { class: 'limits-list', id: 'docs-limits' });
  for (const [k, label] of LIMITS_LIST) limits.append(el('dt', { 'data-key': k }, label, ' ', el('code', {}, k)), el('dd', {}, topValue(k)));
  root.replaceChildren(
    el(
      'section',
      { class: 'pane docs', 'aria-labelledby': 'docs-heading' },
      el('h2', { id: 'docs-heading' }, 'How to write a bot'),
      el('p', {}, "A bot is one JavaScript source with a function onTick(view, api), and optionally onStart(info). The commands onTick sends are carried out at the end of the tick."),
      el('h3', { id: 'docs-api-heading' }, 'The bot API'),
      el('h4', {}, 'onStart(info), optional, once before the first tick'),
      fieldList('docs-info', INFO_FIELDS),
      el('h4', {}, "onTick(view, api), every tick, with what your side knows at the tick's start"),
      fieldList('docs-view', VIEW_FIELDS),
      el('h4', {}, 'api, the orders you can give'),
      api,
      ...samplesSection(),
      el('h3', { id: 'docs-rules' }, 'The rules'),
      el('ul', { id: 'docs-numbers' }, ...numberLines().map((t) => el('li', {}, t))),
      rulesTable(),
      el('h4', {}, 'Every limit, with its name in the rules file'),
      limits,
      el('h3', { id: 'docs-answers-heading' }, 'Answers to the usual questions'),
      answers,
      el('p', { id: 'docs-fuel', class: 'docs-fuel' }, fuelLine(SIZES)),
      el('p', { class: 'docs-agent' }, el('a', { href: '#/agent' }, 'The same in one Markdown file, for a coding agent'), '.'),
    ),
  );
}
