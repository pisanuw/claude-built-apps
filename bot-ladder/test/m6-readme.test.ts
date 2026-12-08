/**
 * AC-78: the README has the eight headings, in order, says where data lives (Supabase, US East) and how to delete
 * an account. Whether it is free of unexplained jargon is Reviewer's reading.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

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
});
