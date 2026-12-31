// The README's heading says how many apps the catalog lists. hintwise.org
// counts the same apps from daily-project-ideas (studio.json and the built
// ideas), and the portfolio page links here with the same number, so a new
// app row and the heading must change together (owner, 17 Dec 2026: the three
// counts read 61, 76 and 55).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

test('the README heading counts every app row in the catalog once', () => {
  const heading = readme.match(/^# (\d+) apps built by Claude$/m);
  assert.ok(heading, 'the first heading reads "# <N> apps built by Claude"');
  const catalog = readme.slice(readme.indexOf('## The catalog'));
  const hosts = [...catalog.matchAll(/^\| \[[^\]]+\]\(https?:\/\/([^/)]+)/gm)].map((m) => m[1]);
  assert.equal(new Set(hosts).size, hosts.length, `an app is listed twice: ${hosts.filter((h, i) => hosts.indexOf(h) !== i).join(', ')}`);
  assert.equal(Number(heading[1]), hosts.length, `the heading says ${heading[1]}, the catalog lists ${hosts.length}`);
});
