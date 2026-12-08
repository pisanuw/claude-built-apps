/**
 * AC-78: the README has the eight headings, in order, says where data lives (Supabase, US East) and how to delete
 * an account. Whether it is free of unexplained jargon is Reviewer's reading.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HOUSE_BOTS } from '../src/core/house/index.ts';
import { MAP_FILES } from '../src/core/maps/index.ts';

const README = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
const HEADINGS = ['What this is', 'Write your first bot', 'The bot API', 'Ladders and classes', 'The agent track', 'What we keep', 'Delete your data', 'How bots are kept safe'];

describe('AC-78: the README', () => {
  it('has the eight headings of the criterion, in its order', () => {
    const found = [...README.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(found.filter((h) => HEADINGS.includes(h))).toEqual(HEADINGS);
  });

  it('says where the data lives and how to delete an account', () => {
    const keep = README.slice(README.indexOf('## What we keep'), README.indexOf('## Delete your data'));
    expect(keep).toContain('Supabase');
    expect(keep).toContain('US East');
    const del = README.slice(README.indexOf('## Delete your data'), README.indexOf('## How bots are kept safe'));
    expect(del).toContain('**Delete my account**');
    expect(del).toContain('**Delete all my data**');
    expect(del).toContain('**Export my data**');
  });

  it('names every house bot and map, says what the seed does, and explains WebAssembly, Web Worker and Node.js (R6a.1-3)', () => {
    const first = README.slice(README.indexOf('## Write your first bot'), README.indexOf('## The bot API')).replace(/\s+/g, ' ');
    expect(HOUSE_BOTS.length).toBe(4);
    for (const b of HOUSE_BOTS) expect(first).toContain(b.name);
    expect(MAP_FILES.length).toBe(3);
    for (const m of MAP_FILES) expect(first).toContain(m.name);
    expect(first).not.toContain("the map's details");
    expect(first).toContain('a seed (a number that fixes what `api.random` returns, so the same seed plays the same match again)');
    const safe = README.slice(README.indexOf('## How bots are kept safe')).replace(/\s+/g, ' ');
    expect(safe).toContain('WebAssembly (code the browser runs at near native speed, shut off from the page)');
    expect(safe).toContain('Web Worker (a background thread of the page)');
    expect(safe).toContain('Node.js (JavaScript on a server)');
  });
});
