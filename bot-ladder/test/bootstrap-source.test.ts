/**
 * The bootstrap read as a syntax tree (test/bootstrap-scan.ts): R3a.2-2, and Manager's re-check of AC-89 at a762aee,
 * point 5 (D-61). What a function of the bootstrap does when a bot calls it may not depend on anything the bot can
 * replace, and every value it hands to native code is charged for, or listed with the reason it needs no charge.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bootstrap, RULE_LIMITS } from '../src/core/sandbox.ts';
import { scanBootstrap, type Site } from './bootstrap-scan.ts';

type Calls = { privateRecords: { names: string[] }; groups: { name: string; why: string; sites: string[] }[] };
const CALLS = JSON.parse(fs.readFileSync('test/fixtures/native-calls.json', 'utf8')) as Calls;
const PRIVATE = new Set(CALLS.privateRecords.names);
const key = (s: Site) => `${s.where} | ${s.text}`;

describe('R3a.2-2 and Manager\'s point 5: what the bootstrap\'s functions read and call when a bot calls them', () => {
  const scan = scanBootstrap(bootstrap(1, 0, RULE_LIMITS), PRIVATE);

  it('no function of the bootstrap reads a global when it runs: each helper was taken before the bot ran', () => {
    expect(scan.globals.map(key)).toEqual([]);
  });

  it('nor a property of an object it took before the bot ran (a prototype, a constructor), only of its own records', () => {
    expect(scan.members.map(key)).toEqual([]);
  });

  it('every call of code that is not the bootstrap\'s own is on one group of native-calls.json, with its reason', () => {
    const listed = CALLS.groups.flatMap((g) => g.sites);
    expect(new Set(listed).size, 'a site is on two groups').toBe(listed.length);
    const found = [...new Set(scan.calls.map(key))];
    expect(found.filter((k) => !listed.includes(k)), 'a call on no group: charge what it hands on, or list it with the reason').toEqual([]);
    expect(listed.filter((k) => !found.includes(k)), 'listed but gone').toEqual([]);
    for (const g of CALLS.groups) expect(g.why.length, g.name).toBeGreaterThan(40);
  });

  it('the reading sees each form: a global and a captured prototype read when a function runs, and a call; not what runs while the bootstrap starts', () => {
    const src = `(function () {
  var M = Math, AP = Array.prototype, rec = {}, f = function () { return 1; };
  var early = Math.floor(1.5);
  [1].forEach(function (k) { var x = Object.keys({}); });
  (function (a) { var y = JSON.stringify(a); })(1);
  function own() { return 2; }
  function later(v) { var a = Math.trunc(v), b = M.trunc(v), c = AP.slice, d = rec.x, e = new.target; own(); f(); try { g(); } catch (err) { err.name; } return h(v); }
  function h(v) { var undef = undefined, n = NaN; return arguments.length + v.length; }
  return later;
})()`;
    const s = scanBootstrap(src, new Set(['rec']));
    expect(s.globals.map(key)).toEqual(['later | Math', 'later | g']);
    expect(s.members.map(key)).toEqual(['later | M.trunc', 'later | AP.slice']);
    expect(s.calls.map(key)).toEqual(['later | Math.trunc(v)', 'later | M.trunc(v)', 'later | g()']);
  });
});
