// @vitest-environment jsdom
/**
 * AC-79: the in-app docs page `/docs` shows the full bot API, the rules table and the `answers` from rules.json,
 * and, in a line of its own beside the answers, how strings and JSON spend fuel, with the sizes the constants of
 * limits.json give, measured again here in the sandbox (within 10%).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { API_FUNCTIONS } from '../src/core/api.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../src/core/rules.ts';
import { about, fuelConstants, fuelLine, measureSize, type FuelKind } from '../src/lib/fuel-sizes.ts';
import SIZES from '../src/lib/fuel-sizes.json';
import { mountDocsPage } from '../src/ui/docs.ts';
import { factory } from './helpers.ts';

afterEach(() => document.body.replaceChildren());

function docs(): HTMLElement {
  const root = document.createElement('div');
  document.body.append(root);
  mountDocsPage(root);
  return root;
}

describe('AC-79: the docs page', () => {
  it('lists every unit and building with each number rules.json gives it', () => {
    const root = docs();
    const row = (t: string) => [...root.querySelectorAll(`tr[data-thing="${t}"] > *`)].map((c) => c.textContent);
    const n = (v: unknown) => (v === null || v === undefined ? '-' : String(v));
    for (const t of UNIT_TYPES) {
      const u = RULES.units[t];
      expect(row(t), t).toEqual([t, n(u.hp), n(u.vision), n(u.moveTicks), n(u.cost), n(u.buildTicks), n(u.range), n(u.damage), n(u.cooldown), '-']);
    }
    for (const t of BUILDING_TYPES) {
      const b = RULES.buildings[t];
      expect(row(t), t).toEqual([t, n(b.hp), n(b.vision), '-', n(b.cost), n(b.buildTicks), '-', '-', '-', b.trains.join(', ') || '-']);
    }
    const numbers = root.querySelector('#docs-numbers')!.textContent!;
    for (const v of [RULES.startWorkers, RULES.startOre, RULES.nodeOre, RULES.tickCap, RULES.maxUnitsPerPlayer, RULES.fuelPerTick, RULES.overBudgetForfeitTicks, RULES.fuelAtLoad]) expect(numbers).toContain(String(v));
  });

  it('shows every api function with its signature and doc, and every answers entry word for word', () => {
    const root = docs();
    const api = [...root.querySelectorAll('#docs-api dt')].map((d) => d.textContent);
    expect(api).toEqual(API_FUNCTIONS.map((f) => f.signature));
    expect([...root.querySelectorAll('#docs-api dd')].map((d) => d.textContent)).toEqual(API_FUNCTIONS.map((f) => f.doc));
    const keys = [...root.querySelectorAll('#docs-answers dt')].map((d) => d.textContent);
    const vals = [...root.querySelectorAll('#docs-answers dd')].map((d) => d.textContent);
    expect(Object.fromEntries(keys.map((k, i) => [k, vals[i]]))).toEqual(Object.fromEntries(Object.entries(RULES.answers).map(([k, v]) => [k, String(v)])));
    // What AC-91 requires the answers to say, now on the page.
    const text = root.querySelector('#docs-answers')!.textContent!;
    for (const w of ['BigInt', 'Promise', 'await', 'import(']) expect(text).toContain(w);
  });

  it('says how strings and JSON spend fuel in a line of its own, not inside the answers, with the measured sizes', () => {
    const root = docs();
    const line = root.querySelector('#docs-fuel')!;
    expect(line.closest('#docs-answers')).toBeNull();
    expect(line.textContent).toBe(fuelLine(SIZES));
    for (const w of ['String methods', 'JSON.stringify', 'JSON.parse', 'Object.keys', 'Object.entries', 'for ... in', 'time budget']) expect(line.textContent).toContain(w);
    for (const k of ['stringify', 'deepCopy', 'keys'] as const) expect(line.textContent).toContain(`about ${about(SIZES[k])} `);
    expect(root.querySelector('#docs-answers')!.textContent).not.toContain('unit-like objects stringified');
  });

  it('the sizes are those of the current constants (the file was made with them), and the sandbox measures each within 10%', async () => {
    expect(SIZES.constants).toBe(fuelConstants());
    for (const k of ['stringify', 'deepCopy', 'keys'] as FuelKind[]) {
      const now = await measureSize(factory, k);
      expect(Math.abs(now - SIZES[k]) / SIZES[k], `${k}: ${now} against ${SIZES[k]}`).toBeLessThanOrEqual(0.1);
    }
  }, 60_000);

  it('rounds a figure to two significant digits', () => {
    expect(about(49)).toBe('49');
    expect(about(944)).toBe('940');
    expect(about(4096)).toBe('4,100');
    expect(about(7)).toBe('7');
  });
});
