/**
 * The bots the image test plays (probe.ts): the same sources as the runner's tests in Node (test/runner.test.ts,
 * test/ac97.test.ts, test/ac99g.test.ts) and bot-ladder's R1.F1-1 bot, so the image runs what CI runs at full CPU.
 */
export const HOSTILE: [string, string][] = [
  ['an endless loop', 'function onTick() { for (;;) {} }'],
  ['a deep recursion, caught and repeated', 'function d(n) { return d(n + 1) + 1; }\nfunction onTick() { for (;;) { try { d(0); } catch (e) {} } }'],
  ['a regular expression with catastrophic backtracking', 'function onTick() { /^(a+)+$/.test("a".repeat(40) + "b"); }'],
  ['a huge string concatenation', 'var s = "x";\nfunction onTick() { for (;;) { s = s + s; s.charCodeAt(0); } }'],
];

export const GROW: [string, string][] = [
  ['arrays', 'var keep = [];\nfunction onTick() { for (var i = 0; i < 100; i++) keep[keep.length] = [i, i, i, i, i, i, i, i, i, i, i, i, i, i, i, i]; }'],
  ['strings', 'var keep = [], s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0);\nfunction onTick() { var t = s + keep.length; t.charCodeAt(0); keep[keep.length] = t; }'],
  ['Map entries', 'var m = new Map(), n = 0;\nfunction onTick() { for (var i = 0; i < 2000; i++) m.set(n++, "v" + n); }'],
];

/** R1.F1-1's 150-level nest: a stop swallowed frame after frame (the carried line's "nested form"). */
const NEST = `function mk(f) { return { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { f(); for (;;) {} } }; } }; }
function level(n) { if (n === 0) return function () { for (;;) {} }; var inner = level(n - 1); return function () { try { for (var x of mk(inner)) throw 0; } catch (e) {} }; }
var deep = level(150);`;

/** R1.F1-1's bot at 150 levels, in a tick: it forfeits at once (AC-98's words on the page). */
export const R1F11 = `${NEST}
function onTick(v, api) { deep(); api.move(1, 1, 1); }`;

/**
 * R1.F1-1's load forms, nested as in a tick: the 150-level nest run at the top level, and in onStart; each is a load
 * error "fuel" (R3b.1-6 (4), R3b.2-3 (2): round 1's probe modes lt and ls).
 */
export const R1F11_LOADS: [string, string][] = [
  ['at the top level', `${NEST}\ndeep();\nfunction onTick(v, api) { api.move(1, 1, 1); }`],
  ['in onStart', `${NEST}\nfunction onStart() { deep(); }\nfunction onTick(v, api) { api.move(1, 1, 1); }`],
];

export const AC89_BOTS: [string, string][] = [
  ['JSON.stringify of a 20,000-item list', 'var list = []; for (var i = 0; i < 20000; i++) list[i] = { id: i, name: "unit" + i };\nfunction onTick(v, api) { JSON.stringify(list); }'],
  ['"x".repeat(4000000)', 'function onTick(v, api) { "x".repeat(4000000); }'],
  ['new Array(200000).fill(1)', 'function onTick(v, api) { new Array(200000).fill(1); }'],
];

/** AC-97's kinds and AC-46 (iii)'s forms: [what, source, run in the test build with a charge off]. */
export const AC97_BOTS: [string, string, boolean][] = [
  ['a rope of 4 MB compared 300 times a tick', 'var n = 0, big = "a"; for (var k = 0; k < 22; k++) big = big + big; big.charCodeAt(0);\nfunction onTick() { for (var i = 0; i < 300; i++) { var y = big + "y"; if (y < big) n++; } }', false],
  ['for (k in o) over 60,000 keys', 'var o = {}; for (var i = 0; i < 60000; i++) o["k" + i] = i;\nfunction onTick() { for (var j = 0; j < 200; j++) { for (var k in o) { break; } } }', false],
  ['a throw from a recursion 600 frames deep', 'function deep(n) { if (n === 0) throw new Error("x"); return deep(n - 1) + 1; }\nfunction onTick() { for (var i = 0; i < 200; i++) { try { deep(600); } catch (e) {} } }', false],
  ['try { null.x } catch inside a 300-deep stack', 'function deep(n) { if (n === 0) { for (var i = 0; i < 2000; i++) { try { null.x; } catch (e) {} } return 0; } return deep(n - 1) + 1; }\nfunction onTick() { deep(300); }', false],
  ['a built-in with its charge off (the test build)', 'function onTick() { for (var i = 0; i < 300; i++) "x".repeat(4000000).charCodeAt(1); }', true],
];

/**
 * AC-97's CR-17 bot: the rope read a few times a tick, so every tick is under AC-46 (iii)'s bound and the play holds
 * past the backstop (Junior's "about 6 to 10 reads a tick"): void twice, then rejected by (ii) or the mixed case.
 */
export const ROPE_HOLD = (reads: number) => `var n = 0, big = "a"; for (var k = 0; k < 22; k++) big = big + big; big.charCodeAt(0);\nfunction onTick() { for (var i = 0; i < ${reads}; i++) { var y = big + "y"; if (y < big) n++; } }`;

/**
 * CR-19's pairs (AC-97, R3b.3-1): an ordinary line on a text the bot builds, once a tick, every tick inside the fuel
 * and under (iii)'s bound; two such bots hold each play to the backstop.
 */
export const CR19_PAIRS: [string, string][] = [
  ['split(/\\s*,\\s*/) on 1,300 spaces', 'var t = " ".repeat(1300); t.charCodeAt(0);\nfunction onTick(view, api) { var p = t.split(/\\s*,\\s*/); if (p.length < 0) api.log(p[0]); }'],
  ['split(/\\s*,\\s*/) on 1,800 spaces', 'var t = " ".repeat(1800); t.charCodeAt(0);\nfunction onTick(view, api) { var p = t.split(/\\s*,\\s*/); if (p.length < 0) api.log(p[0]); }'],
  ['replace(/(?=x*)/g, "") on 1,600 x', 'var t = "x".repeat(1600); t.charCodeAt(0);\nfunction onTick(view, api) { var p = t.replace(/(?=x*)/g, ""); if (p.length < 0) api.log(p); }'],
  ['replace(/(?=x*)/g, "") on 2,000 x', 'var t = "x".repeat(2000); t.charCodeAt(0);\nfunction onTick(view, api) { var p = t.replace(/(?=x*)/g, ""); if (p.length < 0) api.log(p); }'],
];

/** R3b.F1-1's whole bot (D-93): a global match with 30 capture groups, d or not, on L characters, once a tick. */
export const F1_BOT = (flags: string, L: number) => `var X = "x".repeat(${L}), R = /${'()'.repeat(30)}x/${flags}; X.charCodeAt(0);\nfunction onTick(view, api) { X.match(R); }`;

const UNIT = '{"id":12,"type":"worker","x":31,"y":17,"hp":40,"order":{"type":"mine","node":3}},';
const text = (L: number) => JSON.stringify(UNIT.repeat(Math.ceil(L / UNIT.length)).slice(0, L).replace(/11|22|33|44|55|66|77|88|99|00/g, '12'));
/** AC-99 (g)'s bot: two splits of 2,150 characters a tick, about 97% of its fuel (test/ac99g.test.ts). */
export const G_BOT = `var t = ${text(2150)}; t.charCodeAt(0);\nfunction onTick(view, api) { var n = 0; for (var i = 0; i < 2; i++) n += t.split(/,/).length; if (n < 0) api.log(n); }`;

/**
 * The spammer fixture of AC-6 (bot-ladder/test/fixtures/spammer.ts, which the image does not take), for CR-21's round
 * sample: every command the rules accept on every tick, so its replays are the largest legal ones (up to about 760 KB
 * against itself). image-checks.test.ts holds it equal to the fixture.
 */
export const SPAMMER = `
var flip = 0;
function onTick(view, api) {
  flip = 1 - flip;
  for (var i = 0; i < view.buildings.length; i++) {
    var b = view.buildings[i];
    if (b.done && !b.training) api.train(b.id, b.type === 'base' ? 'worker' : 'marine');
  }
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    api.move(u.id, (u.x + (flip ? 1 : 30)) % 32, (u.y + (flip ? 30 : 1)) % 24);
  }
}
`;
