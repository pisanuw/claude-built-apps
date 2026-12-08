// @vitest-environment jsdom
/**
 * AC-79: the in-app docs page `/docs` shows the full bot API (what `onStart(info)` and `onTick(view, api)` are given,
 * and every `api` function), the rules table and every number of rules.json, and the `answers` from rules.json; and,
 * in a line of its own beside the answers, how strings and JSON spend fuel, with the sizes the constants of
 * limits.json give, measured again here in the sandbox (within 10%). Round 2 of m6a (R6a.1-1, R6a.1-2, Manager's
 * minors (a) and (c)): the tests walk rules.json and the engine's own `view` and `info`, not the page's columns.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { API_FUNCTIONS } from '../src/core/api.ts';
import { newGame, step } from '../src/core/engine.ts';
import { MAP_FILES } from '../src/core/maps/index.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../src/core/rules.ts';
import { buildView, startInfo } from '../src/core/view.ts';
import { about, fuelConstants, fuelLine, measureSize, type FuelKind } from '../src/lib/fuel-sizes.ts';
import SIZES from '../src/lib/fuel-sizes.json';
import { agentFile } from '../src/ui/agent.ts';
import { mountApp } from '../src/ui/app.ts';
import { fieldText, INFO_FIELDS, ioParagraph, ORDER_TYPES, VIEW_FIELDS } from '../src/ui/bot-io.ts';
import { ANSWER_HEADINGS, answerText, headingOf, LIMITS_LIST, mountDocsPage, numberLines, TABLE_COLUMNS, tableRows } from '../src/ui/docs.ts';
import { factory } from './helpers.ts';

afterEach(() => document.body.replaceChildren());

function docs(): HTMLElement {
  const root = document.createElement('div');
  document.body.append(root);
  mountDocsPage(root);
  return root;
}

const R = RULES as unknown as Record<string, unknown>;
const shown = (v: unknown) => (v === null || v === undefined ? '-' : Array.isArray(v) ? v.join(', ') || '-' : String(v));
const CAMEL = /^[a-z]+[A-Z]/;
const valueText = (k: string) => (/Bytes$/.test(k) ? `${(R[k] as number) / 1048576} MB` : (R[k] as number).toLocaleString('en-US'));

/** A view with an enemy in sight and nodes remembered, so every list has an item to read its keys from. */
function fullView() {
  const s = newGame('open-field', 1);
  const base = s.entities.find((e) => e.side === 0 && e.type === 'base')!;
  const foe = s.entities.find((e) => e.side === 1 && e.type === 'worker')!;
  foe.x = base.x + 1;
  foe.y = base.y + 1;
  return { view: buildView(s, 0), info: startInfo(s, 0) };
}

describe('AC-79: the docs page, the rules (R6a.1-2)', () => {
  it('every key of every unit and building in rules.json has a column, and each cell holds its value', () => {
    const root = docs();
    const columns = TABLE_COLUMNS.map(([k]) => k);
    const things: [string, Record<string, unknown>][] = [
      ...UNIT_TYPES.map((t): [string, Record<string, unknown>] => [t, RULES.units[t] as unknown as Record<string, unknown>]),
      ...BUILDING_TYPES.map((t): [string, Record<string, unknown>] => [t, RULES.buildings[t] as unknown as Record<string, unknown>]),
    ];
    for (const [t, v] of things) {
      const row = root.querySelector(`tr[data-thing="${t}"]`)!;
      expect(row.querySelector('th')!.textContent).toBe(t);
      for (const k of Object.keys(v)) expect(columns, `${t}.${k} has no column`).toContain(k);
      for (const k of columns) expect(row.querySelector(`td[data-key="${k}"]`)!.textContent, `${t}.${k}`).toBe(shown(v[k]));
    }
    expect(RULES.units.worker.carry).toBeGreaterThan(0);
    expect(root.querySelector('tr[data-thing="worker"] td[data-key="carry"]')!.textContent).toBe(String(RULES.units.worker.carry));
    expect(root.querySelector('tr[data-thing="worker"] td[data-key="mineTicks"]')!.textContent).toBe(String(RULES.units.worker.mineTicks));
    expect(root.querySelector('tr[data-thing="marine"] td[data-key="trainedAt"]')!.textContent).toBe('barracks');
    expect(root.querySelector('tr[data-thing="barracks"] td[data-key="builtBy"]')!.textContent).toBe('worker');
    // The headings are words, not rules.json's keys.
    const heads = [...root.querySelectorAll('.rules-table thead th')].map((h) => h.textContent ?? '');
    expect(heads).toHaveLength(columns.length + 1);
    for (const h of heads) expect(h, h).not.toMatch(CAMEL);
  });

  it('every top-level number of rules.json is in the limits list, with its key and its value', () => {
    const root = docs();
    const numeric = Object.keys(R).filter((k) => typeof R[k] === 'number');
    expect(numeric.length).toBeGreaterThan(10);
    expect(LIMITS_LIST.map(([k]) => k).sort()).toEqual([...numeric].sort());
    for (const k of numeric) {
      const dt = root.querySelector(`#docs-limits dt[data-key="${k}"]`)!;
      expect(dt.querySelector('code')!.textContent).toBe(k);
      expect(dt.textContent).not.toBe(k);
      const dd = dt.nextElementSibling!;
      expect(dd.tagName).toBe('DD');
      expect(dd.textContent, k).toMatch(new RegExp(`^${(R[k] as number).toLocaleString('en-US')}( |$)`));
    }
    for (const k of ['memoryLimitBytes', 'sandboxMemoryMaxBytes']) {
      expect(root.querySelector(`#docs-limits dt[data-key="${k}"]`)!.nextElementSibling!.textContent).toBe(`${(R[k] as number).toLocaleString('en-US')} (${(R[k] as number) / 1048576} MB)`);
    }
  });

  it('the list above the table: the start, the cap, fuel as the fuel answer words it, memory in MB and each map with its size', () => {
    const root = docs();
    const items = [...root.querySelectorAll('#docs-numbers li')].map((l) => l.textContent ?? '');
    const text = items.join('\n');
    for (const v of [RULES.startWorkers, RULES.startOre, RULES.nodeOre, RULES.tickCap, RULES.maxUnitsPerPlayer, RULES.overBudgetForfeitTicks, RULES.fuelAtLoad]) expect(text).toContain(String(v));
    // R6a.1-2 (2), Manager's (c): "between one and two units", as the fuel answer says, not "1 unit".
    expect(RULES.answers.fuel).toContain('between one and two units');
    expect(text).toContain(`between ${RULES.fuelPerTick} and ${2 * RULES.fuelPerTick} units of fuel`);
    expect(text).not.toMatch(/\b1 unit\b/);
    // M12 of the review: the memory in MB from the file.
    expect(items.find((l) => l.startsWith('Memory:'))).toBe(`Memory: ${RULES.memoryLimitBytes / 1048576} MB a bot; a bot that passes it forfeits.`);
    expect(RULES.memoryLimitBytes / 1048576).toBe(16);
    // M11 of the review: every map, with its name and size.
    const maps = items.find((l) => l.startsWith('Maps:'))!;
    expect(MAP_FILES.length).toBe(3);
    for (const m of MAP_FILES) expect(maps).toContain(`${m.name} (${m.width} by ${m.height})`);
  });
});

describe('AC-79: the docs page, the bot API (R6a.1-1)', () => {
  it('names every field of the view onTick gets, from the engine’s own buildView, with the fields of each item', () => {
    const root = docs();
    const { view } = fullView();
    const listed = [...root.querySelectorAll('#docs-view > dt')].map((d) => d.getAttribute('data-field'));
    expect(listed).toEqual(Object.keys(view));
    const parts = (name: string) => [...root.querySelectorAll(`#docs-view > dt[data-field="${name}"] code`)].slice(1).map((c) => c.textContent);
    expect(parts('supply')).toEqual(Object.keys(view.supply));
    for (const list of ['units', 'buildings', 'enemies', 'nodes'] as const) {
      expect(view[list].length, list).toBeGreaterThan(0);
      expect(parts(list), list).toEqual(Object.keys(view[list][0]));
    }
    for (const dd of root.querySelectorAll('#docs-view dd')) expect((dd.textContent ?? '').length).toBeGreaterThan(10);
    for (const w of ['tick', 'ore', 'supply', 'units', 'buildings', 'enemies', 'nodes', 'hp', 'order']) expect(root.querySelector('#docs-view')!.textContent).toContain(w);
  });

  it('names every field of the info onStart gets, from the engine’s own startInfo, with the parts of each', () => {
    const root = docs();
    const { info } = fullView();
    expect([...root.querySelectorAll('#docs-info > dt')].map((d) => d.getAttribute('data-field'))).toEqual(Object.keys(info));
    const parts = (name: string) => [...root.querySelectorAll(`#docs-info > dt[data-field="${name}"] code`)].slice(1).map((c) => c.textContent);
    for (const k of ['map', 'start', 'enemyStart', 'rules'] as const) expect(parts(k), k).toEqual(Object.keys(info[k]));
    expect(parts('side')).toEqual([]);
    expect(root.querySelector('#docs-info')!.previousElementSibling!.textContent).toMatch(/^onStart\(info\)/);
    expect(root.querySelector('#docs-view')!.previousElementSibling!.textContent).toMatch(/^onTick\(view, api\)/);
  });

  it('the agent file says the same, from the same text', () => {
    const file = agentFile();
    expect(file).toContain(ioParagraph());
    for (const f of [...INFO_FIELDS, ...VIEW_FIELDS]) expect(file).toContain(`- ${fieldText(f)}.`);
    expect(fieldText({ name: 'supply', doc: 'd', parts: ['used', 'max'] })).toBe('`supply` (`used`, `max`): d');
    expect(fieldText({ name: 'tick', doc: 'd' })).toBe('`tick`: d');
  });

  it('shows every api function with its signature and doc', () => {
    const root = docs();
    expect([...root.querySelectorAll('#docs-api dt')].map((d) => d.textContent)).toEqual(API_FUNCTIONS.map((f) => f.signature));
    expect([...root.querySelectorAll('#docs-api dd')].map((d) => d.textContent)).toEqual(API_FUNCTIONS.map((f) => f.doc));
  });
});

describe('m6b: one level further, and the agent file says the same (R6a.2-2, R6a.2-3, Manager\u2019s (e))', () => {
  it('a unit\u2019s order and a building\u2019s training: every key an order of each kind has, and every order type, from the engine', () => {
    const s = newGame('open-field', 1);
    const v0 = buildView(s, 0);
    const [w1, w2, w3] = v0.units;
    const base = v0.buildings[0];
    s.ore[0] = 1000;
    step(s, [['move', w1.id, 6, 6], ['mine', w2.id, v0.nodes[0].id], ['build', w3.id, 'barracks', 9, 9], ['train', base.id, 'worker']], null);
    const v = buildView(s, 0);
    const orders = v.units.map((u) => u.order);
    const kinds = new Set(orders.map((o) => o.type));
    expect([...kinds].sort()).toEqual(['build', 'idle', 'mine', 'move']);
    const root = docs();
    const order = root.querySelector('#docs-view > dd dt[data-field="order"]')!;
    const orderParts = [...order.querySelectorAll('code')].slice(1).map((c) => c.textContent);
    for (const o of orders) for (const k of Object.keys(o)) expect(orderParts, `${o.type}.${k}`).toContain(k);
    // attack's target, which no state at tick 1 has: the view's own type names it.
    expect(orderParts).toEqual(['type', 'x', 'y', 'target', 'node']);
    const orderText = order.nextElementSibling!.textContent!;
    for (const t of ORDER_TYPES) expect(orderText).toContain(`'${t}'`);
    expect([...ORDER_TYPES].slice(1).sort()).toEqual(['attack', 'attackMove', 'build', 'mine', 'move']);
    const training = v.buildings[0].training!;
    expect(training).not.toBeNull();
    const tr = root.querySelector('#docs-view > dd dt[data-field="training"]')!;
    expect([...tr.querySelectorAll('code')].slice(1).map((c) => c.textContent)).toEqual(Object.keys(training));
    expect(root.textContent).toContain('ticksLeft');
  });

  it('the limits list says the fuel count carries over; the agent file has the same rules sentences, every column and the plain headings', () => {
    const root = docs();
    const fuel = root.querySelector('#docs-limits dt[data-key="fuelPerTick"]')!.textContent!;
    expect(fuel).toContain('(the count carries over)');
    const file = agentFile();
    expect(file).not.toMatch(/\b1 unit of fuel\b/);
    for (const t of numberLines()) expect(file).toContain(`- ${t}`);
    expect(file).toContain(`| Thing | ${TABLE_COLUMNS.map(([, h]) => h).join(' | ')} |`);
    for (const [t, cells] of tableRows()) expect(file).toContain(`| ${t} | ${cells.join(' | ')} |`);
    for (const k of Object.keys(RULES.answers)) expect(file).toContain(`- **${headingOf(k)}** (\`${k}\`): `);
    expect(file).toContain(`overBudgetForfeitTicks (${RULES.overBudgetForfeitTicks})`);
    // The nested fields reach the agent file through the same text.
    expect(file).toContain('`order` of each item');
    expect(file).toContain('`ticksLeft`');
  });
});

describe('AC-79: the docs page, the answers (R6a.1-2 (3), Manager’s (c))', () => {
  it('every answer under a plain heading, its text word for word with each rules key followed by its value', () => {
    const root = docs();
    const dts = [...root.querySelectorAll('#docs-answers dt')];
    expect(dts.map((d) => d.getAttribute('data-answer'))).toEqual(Object.keys(RULES.answers));
    for (const d of dts) {
      const k = d.getAttribute('data-answer')!;
      expect(ANSWER_HEADINGS[k], `${k} has a heading`).toBeTruthy();
      expect(d.textContent).toBe(headingOf(k));
      expect(d.textContent, k).not.toMatch(CAMEL);
      const v = (RULES.answers as Record<string, string>)[k];
      expect(d.nextElementSibling!.textContent).toBe(answerText(v));
      // Word for word: taking the inserted values out gives the answer back.
      expect(LIMITS_LIST.reduce((t, [key]) => t.split(`${key} (${valueText(key)})`).join(key), answerText(v))).toBe(v);
    }
    const text = root.querySelector('#docs-answers')!.textContent!;
    for (const w of ['BigInt', 'Promise', 'await', 'import(']) expect(text).toContain(w);
    expect(text).toContain(`on overBudgetForfeitTicks (${RULES.overBudgetForfeitTicks}) ticks forfeits`);
    expect(text).toContain(`may use fuelAtLoad (${RULES.fuelAtLoad}) units`);
    expect(text).toContain(`may hold memoryLimitBytes (${RULES.memoryLimitBytes / 1048576} MB)`);
    expect(text).toContain(`sandboxMemoryMaxBytes (${RULES.sandboxMemoryMaxBytes / 1048576} MB)`);
    expect(text).toContain(`fuelPerTick (${RULES.fuelPerTick}) is one unit`);
  });

  it('a key with no heading of its own reads as words', () => {
    expect(headingOf('someNewKey')).toBe('Some new key');
    expect(headingOf('walls')).toBe('Walls');
    expect(headingOf('valueAtCap')).toBe('Who wins at the tick cap');
    expect(answerText('no key here')).toBe('no key here');
    expect(answerText('tickCap and tickCapx')).toBe(`tickCap (${RULES.tickCap.toLocaleString('en-US')}) and tickCapx`);
  });
});

describe('AC-79: the fuel line (Manager’s minor (a))', () => {
  it('a line of its own, not inside the answers, with where trouble starts and where most ticks go over', () => {
    const root = docs();
    const line = root.querySelector('#docs-fuel')!;
    expect(line.closest('#docs-answers')).toBeNull();
    expect(line.textContent).toBe(fuelLine(SIZES));
    for (const w of ['String methods', 'JSON.stringify', 'JSON.parse', 'Object.keys', 'Object.entries', 'for ... in', 'time budget']) expect(line.textContent).toContain(w);
    const t = line.textContent!;
    expect(t).toContain(`now and then at about ${about(SIZES.stringifySome)} unit-like objects stringified, ${about(SIZES.deepCopySome)} deep-copied`);
    expect(t).toContain(`or ${about(SIZES.keysSome)} keys listed`);
    expect(t).toContain(`most ticks go over at about ${about(SIZES.stringify)}, ${about(SIZES.deepCopy)} and ${about(SIZES.keys)}`);
    expect(t).toContain('Stay well under the first figures.');
    expect(t.indexOf(about(SIZES.stringifySome))).toBeLessThan(t.indexOf(`about ${about(SIZES.stringify)},`));
    // Where trouble starts is below where most ticks go over, and below what Manager saw forfeit (34, 24 and 650).
    expect(SIZES.stringifySome).toBeLessThan(SIZES.stringify);
    expect(SIZES.deepCopySome).toBeLessThan(SIZES.deepCopy);
    expect(SIZES.keysSome).toBeLessThan(SIZES.keys);
    expect(SIZES.stringifySome).toBeLessThan(34);
    expect(SIZES.deepCopySome).toBeLessThan(24);
    expect(SIZES.keysSome).toBeLessThan(650);
    expect(root.querySelector('#docs-answers')!.textContent).not.toContain('unit-like objects stringified');
  });

  it('the sizes are those of the current constants (the file was made with them), and the sandbox measures each within 10%', async () => {
    expect(SIZES.constants).toBe(fuelConstants());
    for (const k of ['stringify', 'deepCopy', 'keys'] as FuelKind[]) {
      const most = await measureSize(factory, k);
      expect(Math.abs(most - SIZES[k]) / SIZES[k], `${k}: ${most} against ${SIZES[k]}`).toBeLessThanOrEqual(0.1);
      const some = await measureSize(factory, k, 'some');
      const want = SIZES[`${k}Some`];
      expect(Math.abs(some - want) / want, `${k} (some): ${some} against ${want}`).toBeLessThanOrEqual(0.1);
    }
  }, 120_000);

  it('rounds a figure to two significant digits', () => {
    expect(about(49)).toBe('49');
    expect(about(944)).toBe('940');
    expect(about(624)).toBe('620');
    expect(about(4096)).toBe('4,100');
    expect(about(7)).toBe('7');
  });
});

describe('AC-79: the docs page by its address (R6a.1-2 (4))', () => {
  const deps = () => ({ runMatch: () => ({ done: new Promise<never>(() => {}), cancel: () => {} }), readToken: () => '', raf: () => 0, cancelRaf: () => {} });

  it('#/docs opens it, and the top bar’s Docs link points there', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const location = { hash: '#/docs' };
    mountApp(root, { ...deps(), location });
    expect(root.querySelector('#docs-heading')!.textContent).toBe('How to write a bot');
    expect(root.querySelector('#docs-view')).not.toBeNull();
    expect(root.querySelector('#docs-link')!.getAttribute('href')).toBe('#/docs');
  });

  it('the /docs path becomes #/docs', () => {
    const before = window.location.href;
    history.replaceState(null, '', '/docs');
    try {
      const root = document.createElement('div');
      document.body.append(root);
      mountApp(root, deps());
      expect(window.location.pathname).toBe('/');
      expect(window.location.hash).toBe('#/docs');
      expect(root.querySelector('#docs-heading')).not.toBeNull();
    } finally {
      history.replaceState(null, '', before);
    }
  });
});
