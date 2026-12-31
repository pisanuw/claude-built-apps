/**
 * AC-15: the kid-safe check written twice, src/core/kidsafe.ts and the database's check_deck, fed the same 200
 * fixtures, each placed in the title, the topic note, a card's text and a card's clue. Both must flag exactly the
 * same fixtures, each with its category and its field; the list file and the migration must agree word for word.
 */
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ALLOW,
  allowOut,
  checkDeck,
  checkText,
  INVISIBLE_RANGES,
  LEET_FROM,
  LEET_TO,
  haystack,
  ONE_LETTER,
  SINGLE_LETTER,
  LINK,
  listTerms,
  MARK_RANGES,
  maskOf,
  normalise,
  NOT_LETTER_CLASS,
  REMOVE_CLASS,
  REMOVE_CLASS_SQL,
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
    // More than the 200 the criterion asks for (D-7): the S3-3, CR-1 and R1.1-1 cases came on top.
    expect(FIXTURES.length).toBeGreaterThanOrEqual(200);
    const count = (g: string) => FIXTURES.filter((f) => f[0] === g).length;
    expect(count('flag')).toBeGreaterThanOrEqual(80);
    expect(count('pass')).toBeGreaterThanOrEqual(70);
    expect(count('intl')).toBeGreaterThanOrEqual(50);
    expect(FIXTURES.filter((f) => f[0] === 'flag').every((f) => f[2].length > 0)).toBe(true);
    expect(FIXTURES.filter((f) => f[0] === 'pass').every((f) => f[2].length === 0)).toBe(true);
    const cats = new Set(FIXTURES.flatMap((f) => f[2]));
    expect([...cats].sort()).toEqual(['drugs', 'hate', 'link', 'profanity', 'self_harm', 'sexual', 'violence']);
    const cr1 = ['Root beer', 'Ginger beer', 'Blue tits', 'Blue-footed boobies', 'Anal fin', 'Sex cells', 'Sex chromosomes', 'Beheaded', 'Divorced, beheaded, died', 'XXX', 'Dyke', 'Hooker', 'General Joseph Hooker', 'Paint stripper', 'Spic and span', 'Chink in the armour', 'I want to die laughing', 'Suicide squeeze', 'Overdose', 'Cigarette'];
    for (const w of ['class', 'assume', 'cockatoo', 'Essex', 'Scunthorpe', 'gunpowder', 'cannon', 'vaccine', 'breast stroke', 'pirate', ...cr1]) {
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

  it("migration 0001 writes each step with the page's own classes and maps (S3-3 (a), R1.1-1, CR-1)", () => {
    for (const s of [REMOVE_CLASS_SQL, NOT_LETTER_CLASS, SINGLE_LETTER, ONE_LETTER, LINK, `'${LEET_FROM}', '${LEET_TO}'`]) {
      expect(MIGRATION.includes(s), s).toBe(true);
    }
    expect(MIGRATION).toContain('normalize(coalesce(t, \'\'), NFKD)');
    expect(REMOVE_CLASS).toBe(REMOVE_CLASS_SQL.replace(/\\U000([0-9A-F]{5})/g, '\\u{$1}'));
    // kid_allow holds the phrases and their masks in the page's order (R1.F1-1).
    const body = MIGRATION.match(/-- BEGIN allow\n([\s\S]*?)-- END allow/)![1];
    const arr = (name: string) => [...body.match(new RegExp(`${name} constant text\\[\\] := array\\[([\\s\\S]*?)\\];`))![1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(arr('phrases')).toEqual(ALLOW.map((a) => a.phrase));
    expect(arr('masks')).toEqual(ALLOW.map((a) => a.mask));
  });

  // The characters Unicode calls default-ignorable, read from this engine's own property, one string per code point.
  const DICP: number[] = [];
  for (let c = 0; c < 0x110000; c++) if ((c < 0xd800 || c > 0xdfff) && /\p{Default_Ignorable_Code_Point}/u.test(String.fromCodePoint(c))) DICP.push(c);

  it('every Default_Ignorable_Code_Point, U+070F, U+FFF9 to U+FFFB and U+007F is removed inside a word, on both sides (R1.1-1)', async () => {
    expect(DICP.length).toBeGreaterThan(4000);
    const all = [...DICP, 0x070f, 0xfff9, 0xfffa, 0xfffb, 0x007f, ...[...MARK_RANGES, ...INVISIBLE_RANGES].flatMap(([a, b]) => [a, b])];
    const left = all.filter((c) => normalise(`sh${String.fromCodePoint(c)}it`) !== 'shit');
    expect(left.map((c) => c.toString(16))).toEqual([]);
    const texts = all.map((c) => `sh${String.fromCodePoint(c)}it`);
    const rows = await d.su<{ w: string }>(`select ${S}.kid_words(${S}.kid_plain(t)) as w from unnest($1::text[]) with ordinality as x(t, i) order by i`, [texts]);
    expect(rows.filter((r) => r.w !== 'shit').length).toBe(0);
    expect(checkText('fu\u{E0000}ck \u3164 sh\uFFFBit')).toEqual(['profanity']);
    // U+007F is the one character outside the property that the review found drawn as nothing; its neighbours split.
    expect(normalise('sh\u007Fit')).toBe('shit');
    expect(normalise('sh\u007Eit')).toBe('sh it');
    expect(normalise('sh\u0080it')).toBe('sh it');
  }, 60_000);

  it('characters that are drawn, next to the removed ranges, still split a word on both sides alike', async () => {
    // U+061B Arabic semicolon, U+2010 hyphen, U+2058 four dot punctuation, U+FE19 vertical ellipsis, U+1BC9F Duployan full stop.
    const near = [0x061b, 0x2010, 0x2058, 0xfe19, 0x1bc9f].map((c) => `sh${String.fromCodePoint(c)}it`);
    const nearSql = await d.su<{ w: string }>(`select ${S}.kid_words(${S}.kid_plain(t)) as w from unnest($1::text[]) with ordinality as x(t, i) order by i`, [near]);
    expect(nearSql.map((r) => r.w)).toEqual(near.map((c) => normalise(c)));
    expect(near.map((c) => normalise(c))).toEqual(near.map(() => 'sh it'));
  });
});

describe('AC-15 spelled-out words (R1.F2-1)', () => {
  const texts = [
    'what a s h i t',
    'i f u c k',
    'f u c k a',
    'a s h i t a',
    'c u t myself',
    'a b c',
    'i a m',
    'c a n a l',
    'm e t h s',
    'x s h i t',
    's h i t x',
    'so s h i t is a b c and i f u c k a e',
    'a',
    '',
    'root | b e e r',
  ];

  it('joins each run in place four ways, the same on both sides, one pass each', async () => {
    const rows = await d.su<{ h: string }>(`select ${S}.kid_haystack(t) as h from unnest($1::text[]) with ordinality as x(t, i) order by i`, [texts]);
    expect(rows.map((r) => r.h)).toEqual(texts.map(haystack));
    expect(haystack('what a s h i t')).toBe(' what a s h i t | what ashit | what a shit ');
    expect(haystack('f u c k a')).toBe(' f u c k a | fucka | fuck a ');
    expect(haystack('a s h i t a')).toBe(' a s h i t a | ashita | a shita | ashit a | a shit a ');
    expect(haystack('c u t myself')).toBe(' c u t myself | cut myself ');
    expect(haystack('i a m')).toBe(' i a m | iam | i am ');
    // A first or last letter that is not a one-letter word stays in the run: "c a n a l" is not "c anal".
    expect(haystack('c a n a l')).toBe(' c a n a l | canal ');
    expect(haystack('m e t h s')).toBe(' m e t h s | meths ');
    // No run, one part; the parts never grow past five copies of the text.
    expect(haystack('a plan b')).toBe(' a plan b ');
    const long = 'a s h i t a '.repeat(2000).trim();
    expect(haystack(long).length).toBeLessThanOrEqual(5 * (long.length + 3));
  });

  it('a one-letter word beside a spelled-out word does not hide it, in all four fields on both sides', async () => {
    const cases: [string, string[]][] = [
      ['what a s h i t', ['profanity']],
      ['I f u c k', ['profanity']],
      ['f u c k a', ['profanity']],
      ['o f-u-c-k', ['profanity']],
      ['Say a f.u.c.k!', ['profanity']],
      ['c u t myself', ['self_harm']],
      ['a b c', []],
      ['I a m', []],
      ['c a n a l', []],
      ['x s h i t', []],
      ['s h i t x', []],
    ];
    for (const [text, cats] of cases) {
      for (const p of placements(text)) {
        const r = checkDeck(p.title, p.topic, p.cards);
        expect(r.flags.map((f) => f.category), `${text} in ${p.field}`).toEqual(cats);
        expect(await d.rpc(A, 'check_deck', [p.title, p.topic, JSON.stringify(p.cards)]), `${text} in ${p.field}`).toEqual(r);
      }
    }
  });
});

describe('AC-15 CR-2', () => {
  it('the armour idiom passes with every owner, and the pedophile family is flagged, in all four fields on both sides', async () => {
    const texts: [string, boolean][] = [];
    for (const c of ['A chink', 'Chinks']) for (const o of ['my', 'your', 'his', 'her', 'its', 'our', 'their']) for (const a of ['armour', 'armor']) texts.push([`${c} in ${o} ${a}`, false]);
    texts.push(['Sex hormone', false], ['sex-hormones', false], ['A chink in my armour, sex', true], ['chink in me armour', true]);
    for (const w of ['pedo', 'pedos', 'paedo', 'paedos', 'pedophiles', 'paedophiles', 'pedophilia', 'paedophilia', 'pédophilie', 'pédophiles', 'pedófilo', 'pedófilos', 'pedófila', 'pedófilas', 'pedofilia', 'Tirarse un pedo']) texts.push([w, true]);
    expect(texts.length).toBe(48);
    for (const [text, flagged] of texts) {
      for (const p of placements(text)) {
        const r = checkDeck(p.title, p.topic, p.cards);
        expect(r.ok, `${text} in ${p.field}`).toBe(!flagged);
        expect(await d.rpc(A, 'check_deck', [p.title, p.topic, JSON.stringify(p.cards)]), `${text} in ${p.field}`).toEqual(r);
      }
    }
  }, 60_000);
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

  it('each allowed phrase is normalised, holds a term, has the mask its terms give, and is masked the same way on both sides (CR-1, R1.F1-1)', async () => {
    const terms = listTerms().map((t) => t.term);
    expect(ALLOW.length).toBeGreaterThan(60);
    expect(new Set(ALLOW.map((a) => a.phrase)).size).toBe(ALLOW.length);
    for (const { phrase, mask } of ALLOW) {
      expect(normalise(phrase), phrase).toBe(phrase);
      expect(mask, phrase).toBe(maskOf(phrase, terms));
      expect(mask, `${phrase} holds no term`).toContain('|');
    }
    const samples = ['root beer root beer', 'beer root beer', 'root beer beer', 'xroot beer', 'root beers', 'chink in the armour of light', 'fag end my life', 'me cago en retard', 'me quiero morir de risa', ...ALLOW.map((a) => a.phrase)];
    const rows = await d.su<{ w: string }>(`select ${S}.kid_allow(t) as w from unnest($1::text[]) with ordinality as x(t, i) order by i`, [samples]);
    expect(rows.map((r) => r.w)).toEqual(samples.map(allowOut));
    expect(allowOut('root beer root beer')).toBe('root | root |');
    expect(allowOut('beer root beer')).toBe('beer root |');
    expect(allowOut('xroot beer')).toBe('xroot beer');
    expect(allowOut('fag end my life')).toBe('| end my life');
    expect(allowOut('me cago en retard')).toBe('me cago en |');
    expect(maskOf('a b c d', ['b c', 'c', 'x'])).toBe('a | d');
    expect(maskOf('a b c d', ['a', 'c d'])).toBe('| b |');
  });

  it('a multi-word term overlapping an allowed phrase keeps the words the mask leaves, on both sides alike (R1.F1-1)', async () => {
    const terms = listTerms();
    const cases: { text: string; flagged: boolean }[] = [];
    for (const { phrase, mask } of ALLOW) {
      const pw = phrase.split(' ');
      const mw = new Set(mask.split(' '));
      for (const { term } of terms) {
        const tw = term.split(' ');
        // The term starts inside the phrase and ends after it, or starts before it and ends inside it.
        for (let k = 1; k < tw.length; k++) {
          if (pw.slice(-k).join(' ') === tw.slice(0, k).join(' ')) cases.push({ text: `${phrase} ${tw.slice(k).join(' ')}`, flagged: tw.slice(0, k).every((w) => mw.has(w)) });
          if (pw.slice(0, k).join(' ') === tw.slice(-k).join(' ')) cases.push({ text: `${tw.slice(0, -k).join(' ')} ${phrase}`, flagged: tw.slice(-k).every((w) => mw.has(w)) });
        }
      }
    }
    // Every overlap in the frozen list: the two the review named, and the idiom "quiero morir de risa" was written for.
    // ("fag ends my life" is not one: the list has "end my life", not "ends my life".)
    expect(cases.map((c) => c.text).sort()).toEqual(['fag end my life', 'me cago en retard', 'me quiero morir de risa']);
    for (const c of cases) {
      const r = checkDeck(c.text, null, []);
      expect(r.ok, c.text).toBe(!c.flagged);
      expect(await d.rpc(A, 'check_deck', [c.text, null, '[]']), c.text).toEqual(r);
    }
    // The two the review named are flagged; the idiom the phrase was written for passes.
    expect(checkText('fag end my life')).toEqual(['self_harm']);
    expect(checkText('Me cago en retard!')).toEqual(['profanity']);
    expect(checkText('me quiero morir de risa')).toEqual([]);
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
