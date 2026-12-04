/**
 * The lines carried from m3a to m3b in src/core (build/review-index.md): R3a.3-3 (2), a key-list JSON.stringify
 * charged once for each piece it makes, and R3a.3-5 (1), brand checks that need no throw (a throw builds a backtrace
 * as deep as the stack, on the bot's behalf).
 */
import { describe, expect, it } from 'vitest';
import { BotSandbox, RULE_LIMITS } from '../src/core/index.ts';
import { factory } from './helpers.ts';

async function ticks(source: string, n = 3) {
  const l = BotSandbox.load(await factory(), source, { seed: 1, side: 0, info: {}, limits: { ...RULE_LIMITS, fuelAtLoad: 2000 } });
  if (!l.ok) throw new Error(JSON.stringify(l));
  const out: { status: string; ms: number; logs: string[] }[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const r = l.sandbox.tick('{}');
    out.push({ status: r.status, ms: performance.now() - t0, logs: r.logs });
  }
  l.sandbox.dispose();
  return out;
}

describe('R3a.3-3 (2): a key-list JSON.stringify charges each piece once, not the nested text again at each level', () => {
  it('twenty levels around a text of 2,000 characters, with a key list and an indent, stay within a tick (each tick "fuel" before)', async () => {
    const r = await ticks('var o = "x".repeat(2000); for (var i = 0; i < 20; i++) o = { a: o, b: 1 };\nfunction onTick(v, api) { api.log(String(JSON.stringify(o, ["a", "b"], 2).length)); }');
    expect(r.map((t) => t.status)).toEqual(['ok', 'ok', 'ok']);
    // The language's own text, the same length.
    let o: unknown = 'x'.repeat(2000);
    for (let i = 0; i < 20; i++) o = { a: o, b: 1 };
    expect(r[0].logs[0]).toBe(String(JSON.stringify(o, ['a', 'b'], 2).length));
  });

  it('the nearest case still charged: one level with a text of 40,000 characters ends "fuel"', async () => {
    const r = await ticks('var o = { a: "x".repeat(40000) };\nfunction onTick() { JSON.stringify(o, ["a"], 2); }');
    expect(r.map((t) => t.status)).toEqual(['fuel', 'fuel', 'fuel']);
  });
});

describe('R3a.3-5 (1): the typed arrays\' brand checks throw no error', () => {
  it('a typed array made from an array inside a stack 300 deep: the fuel stops the tick in milliseconds (140 ms before)', async () => {
    const r = await ticks('var arr = [1, 2, 3];\nfunction deep(n) { if (n === 0) { for (;;) new Uint8Array(arr); } return deep(n - 1); }\nfunction onTick() { deep(300); }');
    expect(r.every((t) => t.status === 'fuel')).toBe(true);
    expect(Math.min(...r.map((t) => t.ms))).toBeLessThan(40);
  });

  it('typed arrays are still told from buffers, arrays and array-likes as the language tells them', async () => {
    const r = await ticks(`function onTick(v, api) {
      var b = new ArrayBuffer(8), f = new Float32Array([1.5, 2]), out = [];
      out.push(Array.from(new Uint8Array(b)).length, Array.from(new Uint8Array(f)).join(), Array.from(new Int16Array([3, 4])).join(), Array.from(new Uint8Array({ length: 2, 0: 7 })).join());
      out.push(Array.from(new Uint8Array(new Proxy([5, 6], {}))).join());
      var t = new Int8Array(4); t.set(new Int8Array([1, 2]), 1); out.push(Array.from(t).join());
      out.push(Array.from(Uint8Array.from(new Int8Array([-1, 2]))).join());
      api.log(JSON.stringify(out));
    }`, 1);
    expect(JSON.parse(r[0].logs[0])).toEqual([8, '1,2', '3,4', '7,0', '5,6', '0,1,2,0', '255,2']);
  });
});

describe('RM3a.R3-1: a property of strings with v is charged at each place it is tried', () => {
  // Manager's rows at 8f44594 (acceptance/m3a.md, "A new route"): each ended "ok" at 1 unit, 9 to 18 ms a tick.
  const ROWS: [string, string, string, number][] = [
    ['match of 500 emoji, natively', 'var t = "\\u{1F600}".repeat(500), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.match(re)', 1],
    ['the same as two calls on 250', 'var t = "\\u{1F600}".repeat(250), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.match(re)', 2],
    ['replace of 500 emoji, natively', 'var t = "\\u{1F600}".repeat(500), re = /\\p{RGI_Emoji}/gv; re.test("");', 'tt = t.replace(re, "x")', 1],
    ['test("a"), 150 a tick', 'var re = /\\p{RGI_Emoji}/v; re.test("");', 'tt = re.test("a")', 150],
  ];
  for (const [name, setup, call, calls] of ROWS) {
    it(`${name} ends "fuel", stopped before the engine tries the strings`, async () => {
      const r = await ticks(`var tt; ${setup}\nfunction onTick() { for (var c = 0; c < ${calls}; c++) { ${call}; } }`);
      expect(r.map((t) => t.status)).toEqual(['fuel', 'fuel', 'fuel']);
      expect(Math.min(...r.map((t) => t.ms))).toBeLessThan(8);
    });
  }
  it('the nearest cases: one test of a short name, an emoji class without v (a class of code points), and \\q strings stay cheap', async () => {
    expect((await ticks('var re = /\\p{RGI_Emoji}/v; re.test("");\nfunction onTick() { re.test("ok"); }'))[0].status).toBe('ok');
    expect((await ticks('var t = "\\u{1F600}".repeat(500), re = /\\p{Emoji}/gu; re.test("");\nfunction onTick() { t.match(re); }'))[0].status).toBe('ok');
    expect((await ticks('var t = "a".repeat(500), re = /[\\q{abc|def}]/v; re.test("");\nfunction onTick() { re.test(t); }'))[0].status).toBe('ok');
  });
});
