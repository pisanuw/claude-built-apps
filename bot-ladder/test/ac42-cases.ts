/**
 * AC-42's 22 fixed cases: each a visitor's source against a house bot on a map and seed, as the page's worker plays
 * it (src/worker/run-match.ts, `runRequest`: side A "Your bot", logs kept). test/fixtures/ac42-hashes.json holds the
 * SHA-256 of each answer (the replay, or the load error) as Node's `runRequest` makes it; the hub's runner (bot-ladder-worker/test/ac42.test.ts) and
 * the page's worker in a browser (e2e/hosts-replays.spec.ts) must each give the same, so the two give the same.
 */
import { houseBot } from '../src/core/house/index.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';

export interface Ac42Case {
  name: string;
  source: string;
  opponent: 'idle' | 'rusher' | 'turtler';
  mapId: 'open-field' | 'corridor';
  seed: number;
}

const withLine = (line: string) => STARTER_BOT.replace(/function onTick\(view, api\) \{\n/, (m) => `${m}${line}\n`);
const NESTED = `function mk(f) { return { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { f(); for (;;) {} } }; } }; }
function level(n) { if (n === 0) return function () { for (;;) {} }; var inner = level(n - 1); return function () { try { for (var x of mk(inner)) throw 0; } catch (e) {} }; }
var deep = level(150);
function onTick(v, api) { deep(); api.move(1, 1, 1); }`;

export const AC42_CASES: Ac42Case[] = [
  { name: 'the starter against the Rusher on Open field', source: STARTER_BOT, opponent: 'rusher', mapId: 'open-field', seed: 1 },
  { name: 'the starter against the Turtler on Corridor', source: STARTER_BOT, opponent: 'turtler', mapId: 'corridor', seed: 1 },
  { name: 'the starter against Idle, seed 7', source: STARTER_BOT, opponent: 'idle', mapId: 'open-field', seed: 7 },
  { name: 'the starter against the Rusher on Corridor, seed 42', source: STARTER_BOT, opponent: 'rusher', mapId: 'corridor', seed: 42 },
  { name: 'ends by the tick cap: a bot that does nothing against Idle', source: 'function onTick(view, api) {}', opponent: 'idle', mapId: 'corridor', seed: 1 },
  { name: 'a forfeit by the 100-tick rule: a loop', source: 'function onTick() { for (;;) {} }', opponent: 'idle', mapId: 'open-field', seed: 1 },
  { name: 'a forfeit by fuel at once: a stop swallowed frame after frame (R1.F1-1)', source: NESTED, opponent: 'idle', mapId: 'open-field', seed: 1 },
  { name: 'a forfeit by memory: buffers', source: 'var keep = [];\nfunction onTick() { keep[keep.length] = new ArrayBuffer(1048576); }', opponent: 'idle', mapId: 'open-field', seed: 1 },
  { name: 'grows only strings', source: 'var keep = [], s = "x"; for (var i = 0; i < 18; i++) s = s + s; s.charCodeAt(0);\nfunction onTick() { var t = s + keep.length; t.charCodeAt(0); keep[keep.length] = t; }', opponent: 'rusher', mapId: 'open-field', seed: 1 },
  { name: 'one of the three bots of AC-89: a long repeat each tick', source: 'function onTick(v, api) { "x".repeat(4000000); }', opponent: 'idle', mapId: 'open-field', seed: 1 },
  { name: 'a regular expression line of AC-99: a backreference on the view text', source: withLine('  if (/(\\d)\\1/.test(JSON.stringify(view)) && view.tick < 0) api.log("x");'), opponent: 'rusher', mapId: 'open-field', seed: 1 },
  { name: 'a regular expression line of AC-99: the view text split by /,/', source: withLine('  var parts = JSON.stringify(view).split(/,/); if (parts.length < 0) api.log(parts[0]);'), opponent: 'rusher', mapId: 'open-field', seed: 1 },
  { name: 'the Rusher\'s source as the visitor\'s bot against the Turtler', source: houseBot('rusher')!.source, opponent: 'turtler', mapId: 'open-field', seed: 3 },
  { name: 'the Turtler\'s source as the visitor\'s bot against the Rusher on Corridor', source: houseBot('turtler')!.source, opponent: 'rusher', mapId: 'corridor', seed: 5 },
  { name: 'a bot that throws on every tick', source: 'function onTick(view) { throw new Error("tick " + view.tick); }', opponent: 'rusher', mapId: 'open-field', seed: 1 },
  { name: 'a bot that logs every tick (the log is cut off)', source: 'function onTick(view, api) { api.log("tick", view.tick, { ore: view.ore }); }', opponent: 'idle', mapId: 'corridor', seed: 2 },
  { name: 'a bot that uses api.random and onStart', source: 'var plan; function onStart(info) { plan = info; }\nfunction onTick(view, api) { var u = view.units[api.random(view.units.length || 1)]; if (u && u.type === "worker") api.move(u.id, u.x + api.random(3) - 1, u.y + api.random(3) - 1); }', opponent: 'rusher', mapId: 'open-field', seed: 11 },
  { name: 'a bot over its fuel now and then, which plays on', source: 'function onTick(view) { if (view.tick % 50 === 7) for (;;) {} }', opponent: 'turtler', mapId: 'open-field', seed: 1 },
  { name: 'a bot that sorts and stringifies its units each tick', source: withLine('  var s = JSON.stringify(view.units.slice().sort(function (a, b) { return b.hp - a.hp; })); if (s.length < 0) api.log(s);'), opponent: 'turtler', mapId: 'corridor', seed: 1 },
  { name: 'a bot that gives bad commands', source: 'function onTick(view, api) { api.move(-1, 1e9, "x"); api.attack({}, []); api.build(1, "castle", 0, 0); }', opponent: 'idle', mapId: 'open-field', seed: 1 },
  { name: 'a catastrophic regular expression each tick', source: 'function onTick() { /^(a+)+$/.test("a".repeat(40) + "b"); }', opponent: 'rusher', mapId: 'corridor', seed: 1 },
  { name: 'a syntax error: no match starts', source: 'function onTick( {', opponent: 'idle', mapId: 'open-field', seed: 1 },
];
