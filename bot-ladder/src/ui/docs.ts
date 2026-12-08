/**
 * The in-app docs page, `#/docs` (also `/docs`; AC-79): the full bot API, the rules table and the `answers`, all
 * generated from `rules.json` and `api.ts`, so the page cannot drift from the game; and, in a line of its own
 * beside the answers, how strings and JSON spend fuel, with the sizes measured from `limits.json`'s constants
 * (src/lib/fuel-sizes.ts). Every string here comes from those files or is fixed text; nothing a person wrote.
 */
import { API_FUNCTIONS } from '../core/api.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../core/rules.ts';
import { fuelLine } from '../lib/fuel-sizes.ts';
import SIZES from '../lib/fuel-sizes.json';
import { el } from './dom.ts';

const cell = (v: unknown) => (v === null || v === undefined ? '-' : String(v));

/** The rules table: one row per unit and building, with every number rules.json gives it. */
export function rulesTable(): HTMLElement {
  const head = ['Thing', 'Hit points', 'Vision', 'Move ticks', 'Cost', 'Build ticks', 'Range', 'Damage', 'Cooldown', 'Trains'];
  const body = el('tbody');
  for (const t of UNIT_TYPES) {
    const u = RULES.units[t];
    body.append(el('tr', { 'data-thing': t }, el('th', { scope: 'row' }, t), ...[u.hp, u.vision, u.moveTicks, u.cost, u.buildTicks, u.range, u.damage, u.cooldown, null].map((v) => el('td', {}, cell(v)))));
  }
  for (const t of BUILDING_TYPES) {
    const b = RULES.buildings[t];
    body.append(el('tr', { 'data-thing': t }, el('th', { scope: 'row' }, t), ...[b.hp, b.vision, null, b.cost, b.buildTicks, null, null, null, b.trains.join(', ') || null].map((v) => el('td', {}, cell(v)))));
  }
  return el('div', { class: 'table-wrap' }, el('table', { class: 'rules-table' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))), body));
}

/** `#/docs`. */
export function mountDocsPage(root: HTMLElement): void {
  const r = RULES;
  const answers = el('dl', { class: 'answers', id: 'docs-answers' });
  for (const [k, v] of Object.entries(r.answers)) answers.append(el('dt', {}, k), el('dd', {}, String(v)));
  const api = el('dl', { class: 'api-list', id: 'docs-api' });
  for (const f of API_FUNCTIONS) api.append(el('dt', {}, el('code', {}, f.signature)), el('dd', {}, f.doc));
  root.replaceChildren(
    el(
      'section',
      { class: 'pane docs', 'aria-labelledby': 'docs-heading' },
      el('h2', { id: 'docs-heading' }, 'How to write a bot'),
      el(
        'p',
        {},
        'A bot is one JavaScript source with a function onTick(view, api), and optionally onStart(info). onTick runs every tick with what your side can see and the api below; the commands it sends are carried out at the end of the tick.',
      ),
      el('h3', { id: 'docs-rules' }, 'The rules'),
      el(
        'ul',
        { id: 'docs-numbers' },
        el('li', {}, `Each player starts with a base, ${r.startWorkers} workers and ${r.startOre} ore. Ore nodes hold ${r.nodeOre} ore each.`),
        el('li', {}, `A match lasts at most ${r.tickCap} ticks, with at most ${r.maxUnitsPerPlayer} units a player.`),
        el('li', {}, `Each call of onTick gets ${r.fuelPerTick} unit of fuel; a bot over its budget on ${r.overBudgetForfeitTicks} ticks forfeits. Loading and onStart together get ${r.fuelAtLoad} units.`),
        el('li', {}, `Memory: ${r.memoryLimitBytes / 1048576} MB a bot; a bot that passes it forfeits.`),
        el('li', {}, `Maps: ${MAP_FILES.map((m) => `${m.name} (${m.width} by ${m.height})`).join(', ')}.`),
      ),
      rulesTable(),
      el('h3', { id: 'docs-answers-heading' }, 'Answers to the usual questions'),
      answers,
      el('p', { id: 'docs-fuel', class: 'docs-fuel' }, fuelLine(SIZES)),
      el('h3', { id: 'docs-api-heading' }, 'The bot API'),
      api,
      el('p', {}, el('a', { href: '#/agent' }, 'The same in one Markdown file, for a coding agent'), '.'),
    ),
  );
}
