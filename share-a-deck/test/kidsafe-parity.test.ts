/**
 * AC-15: the kid-safe check written twice, src/core/kidsafe.ts and the database's check_deck, fed the same 200
 * fixtures, each placed in the title, the topic note, a card's text and a card's clue. Both must flag exactly the
 * same fixtures, each with its category and its field; the list file and the migration must agree word for word.
 */
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  checkDeck,
  INVISIBLE_RANGES,
  LEET_FROM,
  LEET_TO,
  LETTER_RUN,
  LINK,
  listTerms,
  MARK_RANGES,
  normalise,
  NOT_LETTER_CLASS,
  REMOVE_CLASS,
  type CheckResult,
} from '../src/core/kidsafe';
import list from '../src/core/blocklist.json';
import { MIGRATION, S, startDb, uid, type Db } from './db';
import { FIXTURES } from './fixtures/kidsafe';

let d: Db;
const A = uid(1);
beforeAll(async () => {
  d = await startDb();
  await d.addUser(A);
}, 60_000);

const placements = (text: string) => [
  { field: 'Title', title: text, topic: null as string | null, cards: [{ t: 'Fine' }] },
  { field: 'Topic note', title: 'Fine', topic: text, cards: [{ t: 'Fine' }] },
  { field: 'Card 2', title: 'Fine', topic: null, cards: [{ t: 'Fine' }, { t: text }] },
  { field: "Card 2's clue", title: 'Fine', topic: null, cards: [{ t: 'Fine' }, { t: 'Fine', h: text }] },
];

describe('AC-15 the fixtures', () => {
  it('are at least 200: at least 80 flagged, 70 passing and 50 of other scripts, accents and emoji, with every category', () => {
    // 227 in all (D-7): the S3-3 cases came on top of the 200 the criterion asks for.
    expect(FIXTURES.length).toBeGreaterThanOrEqual(200);
    const count = (g: string) => FIXTURES.filter((f) => f[0] === g).length;
    expect(count('flag')).toBeGreaterThanOrEqual(80);
    expect(count('pass')).toBeGreaterThanOrEqual(70);
    expect(count('intl')).toBeGreaterThanOrEqual(50);
    expect(FIXTURES.filter((f) => f[0] === 'flag').every((f) => f[2].length > 0)).toBe(true);
    expect(FIXTURES.filter((f) => f[0] === 'pass').every((f) => f[2].length === 0)).toBe(true);
    const cats = new Set(FIXTURES.flatMap((f) => f[2]));
    expect([...cats].sort()).toEqual(['drugs', 'hate', 'link', 'profanity', 'self_harm', 'sexual', 'violence']);
    for (const w of ['class', 'assume', 'cockatoo', 'Essex', 'Scunthorpe', 'gunpowder', 'cannon', 'vaccine', 'breast stroke', 'pirate']) {
      expect(FIXTURES.find((f) => f[1] === w)?.[2], w).toEqual([]);
    }
    expect(new Set(FIXTURES.map((f) => f[1])).size).toBe(FIXTURES.length);
  });

  it('the page flags each as expected, in each of the four fields', () => {
    for (const [, text, cats] of FIXTURES) {
      for (const p of placements(text)) {
        const r = checkDeck(p.title, p.topic, p.cards);
        expect(r, `${JSON.stringify(text)} in ${p.field}`).toEqual({ ok: cats.length === 0, flags: cats.map((category) => ({ field: p.field, category })) });
      }
    }
  });
});

describe('AC-15 the two sides agree', () => {
  it('check_deck answers exactly what checkDeck answers, for every fixture in every field', async () => {
    for (const [, text] of FIXTURES) {
      for (const p of placements(text)) {
        const sql = await d.rpc<CheckResult>(A, 'check_deck', [p.title, p.topic, JSON.stringify(p.cards)]);
        expect(sql, `${JSON.stringify(text)} in ${p.field}`).toEqual(checkDeck(p.title, p.topic, p.cards));
      }
    }
  }, 120_000);

  it('the normaliser gives the same words on both sides', async () => {
    const rows = await d.su<{ w: string }>(`select ${S}.kid_words(${S}.kid_plain(t)) as w from unnest($1::text[]) with ordinality as x(t, i) order by i`, [FIXTURES.map((f) => f[1])]);
    expect(rows.map((r) => r.w)).toEqual(FIXTURES.map((f) => normalise(f[1])));
  });

  it('a deck with many fields names each, in order, on both sides', async () => {
    const cards = [{ t: 'ok' }, { t: 'shit', h: 'www.x.org' }, { t: 'Fine', h: 'rape' }, { t: 'beer' }];
    const r = checkDeck('Drunk', 'heil hitler', cards);
    expect(r.flags.map((f) => `${f.field}: ${f.category}`)).toEqual([
      'Title: drugs',
      'Topic note: hate',
      'Card 2: profanity',
      "Card 2's clue: link",
      "Card 3's clue: sexual",
      'Card 4: drugs',
    ]);
    expect(await d.rpc(A, 'check_deck', ['Drunk', 'heil hitler', JSON.stringify(cards)])).toEqual(r);
    // Cards that are not an array, and cards that are not objects, are read as having no text.
    expect(await d.rpc(A, 'check_deck', ['ok', null, '{"t":"shit"}'])).toEqual(checkDeck('ok', null, []));
    expect(await d.rpc(A, 'check_deck', ['ok', '', '["shit", 5]'])).toEqual({ ok: true, flags: [] });
  });

  it("migration 0001 writes each step with the page's own classes and maps (S3-3 (a))", () => {
    for (const s of [REMOVE_CLASS, NOT_LETTER_CLASS.replace('[^', '[^'), LETTER_RUN, LINK, `'${LEET_FROM}', '${LEET_TO}'`]) {
      expect(MIGRATION.includes(s), s).toBe(true);
    }
    expect(MIGRATION).toContain('normalize(coalesce(t, \'\'), NFKD)');
    expect(REMOVE_CLASS).toBe('[\\u0300-\\u036F\\u1AB0-\\u1AFF\\u1DC0-\\u1DFF\\u20D0-\\u20FF\\uFE20-\\uFE2F\\u00AD\\u200B-\\u200F\\u2060\\uFE00-\\uFE0F\\uFEFF]');
    expect(MARK_RANGES.length + INVISIBLE_RANGES.length).toBe(10);
  });
});

describe('AC-15 the list', () => {
  it('is written for this app, covers English, Spanish and French, and every term is already normalised', () => {
    expect(list.header).toMatch(/written for this app/);
    expect(list.header).toMatch(/English and the most common Spanish and French terms/);
    const terms = listTerms();
    expect(terms.length).toBeGreaterThan(300);
    for (const { term } of terms) {
      expect(normalise(term), term).toBe(term);
      expect(term.replace(/ /g, '').length, term).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(terms.map((t) => t.term)).size).toBe(terms.length);
  });

  it('agrees word for word with the block in 0001_init.sql and with the seeded table', async () => {
    const block = MIGRATION.match(/-- BEGIN blocklist\n([\s\S]*?)-- END blocklist/)![1];
    const rows = [...block.matchAll(/\('([a-z ]+)', '([a-z_]+)'\)/g)].map((m) => ({ term: m[1], category: m[2] }));
    expect(rows).toEqual(listTerms());
    const seeded = await d.su<{ term: string; category: string }>(`select term, category from ${S}.blocked_terms order by term collate "C"`);
    expect(seeded).toEqual([...listTerms()].sort((a, b) => (a.term < b.term ? -1 : 1)));
    expect(execFileSync('node', ['scripts/gen-blocklist-sql.mjs', '--check'], { encoding: 'utf8' })).toMatch(/agrees/);
  });
});
