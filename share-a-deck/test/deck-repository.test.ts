/**
 * AC-59 (and the data side of AC-58, AC-60 and AC-70): the same calls against both repositories of
 * src/lib/repository.ts. The live one is supabase-js itself, its requests answered by test/pglite-rest.ts, a real
 * Postgres holding migration 0001 (so row level security, `decks_guard` and the functions decide); the other is the
 * in-memory stand-in the tests and `vite preview` use. Each case runs on both, so the page cannot tell them apart.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DECK_LIMIT_SENTENCE } from '../src/core/limits';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import {
  cardsOf,
  deckFromRow,
  DeckRefusal,
  flagsOf,
  MemoryWorld,
  refusalOf,
  sharedFrom,
  SupabaseDeckRepository,
  type DeckInput,
  type DeckRepository,
} from '../src/lib/repository';
import { PgRest, tokenFor } from './pglite-rest';

const cards = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const deck = (title: string, n = 6, over: Partial<DeckInput> = {}): DeckInput => ({ title, topic: '', cards: cards(n), source: 'typed', ...over });

interface Side {
  name: string;
  /** The repository of a new person, confirmed as an adult when `adult`. */
  person(adult?: boolean): Promise<DeckRepository>;
  /** A term only the database's list knows (an admin's), or one of the browser's list for the in-memory side. */
  term: string;
  /** Hides one of the person's decks as an admin would. */
  hide(id: string, reason: 'reports' | 'admin' | 'term'): Promise<void>;
  /**
   * Moves a deck's last change `minutes` into the past. PGlite's clock moves in whole milliseconds, so two quick writes
   * can share a time; the cases that compare times set them instead of waiting.
   */
  age(id: string, minutes: number): Promise<void>;
}

let rest: PgRest;
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${(0x5a0000 + ++n).toString(16).padStart(12, '0')}`;

const live: Side = {
  name: 'Supabase (PGlite stand-in)',
  async person(adult = true) {
    const id = nextId();
    await rest.addUser(id);
    const client = createClient('https://auth.hintwise.org', 'anon-key', { ...CLIENT_OPTIONS, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(id) });
    const repo = new SupabaseDeckRepository(client);
    if (adult) await repo.confirmAdult();
    return repo;
  },
  term: 'zorblax',
  async hide(id, reason) {
    await rest.su(`update app_share_a_deck.decks set status = 'hidden', hidden_reason = $2 where id = $1`, [id, reason]);
  },
  async age(id, minutes) {
    await rest.su(`update app_share_a_deck.decks set created_at = now() - make_interval(mins => $2), updated_at = now() - make_interval(mins => $2) where id = $1`, [id, minutes]);
  },
};

const world = new MemoryWorld();
const memory: Side = {
  name: 'in memory',
  async person(adult = true) {
    const id = nextId();
    world.addPerson(id, adult);
    return world.repository(id);
  },
  term: 'shit',
  async hide(id, reason) {
    const d = world.decks.get(id)!;
    d.status = 'hidden';
    d.hiddenReason = reason;
  },
  async age(id, minutes) {
    const d = world.decks.get(id)!;
    d.createdAt = d.updatedAt = new Date(Date.now() - minutes * 60_000).toISOString();
  },
};

beforeAll(async () => {
  rest = await PgRest.start();
  // A term an admin added after the deploy: the database knows it, the browser's frozen list does not (AC-59).
  await rest.su(`insert into app_share_a_deck.blocked_terms (term, category) values ('zorblax', 'profanity')`);
}, 60_000);

async function refusal(p: Promise<unknown>): Promise<DeckRefusal> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DeckRefusal) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

describe.each([live, memory])('the deck repository: $name', (side) => {
  it('saves a new deck, changes it and deletes it (AC-59)', async () => {
    const repo = await side.person();
    const saved = await repo.create(deck('Planets', 6, { topic: 'Grade 5 science', source: 'pasted', cards: [{ t: 'Mars', h: 'The red one' }, ...cards(5)] }));
    expect(saved).toMatchObject({ title: 'Planets', topic: 'Grade 5 science', source: 'pasted', status: 'ok', hiddenReason: null, shareCode: null, plays: 0 });
    expect(saved.cards[0]).toEqual({ t: 'Mars', h: 'The red one' });
    expect(await repo.get(saved.id)).toEqual(saved);
    await side.age(saved.id, 60);
    const before = (await repo.get(saved.id))!.updatedAt;
    const changed = await repo.update(saved.id, { title: 'Planets and moons', topic: '', cards: cards(7, 'Moon'), source: 'pasted' });
    expect(changed).toMatchObject({ id: saved.id, title: 'Planets and moons', topic: '', cards: cards(7, 'Moon') });
    expect(new Date(changed.updatedAt).getTime()).toBeGreaterThan(new Date(before).getTime());
    await repo.remove(saved.id);
    expect(await repo.get(saved.id)).toBeUndefined();
    expect(await repo.list()).toEqual([]);
  });

  it('lists newest-changed first, and another person sees none of them', async () => {
    const repo = await side.person();
    const a = await repo.create(deck('A'));
    const b = await repo.create(deck('B'));
    const c = await repo.create(deck('C'));
    await side.age(a.id, 30);
    await side.age(b.id, 20);
    await side.age(c.id, 10);
    expect((await repo.list()).map((d) => d.title)).toEqual(['C', 'B', 'A']);
    await repo.update(a.id, deck('A, changed'));
    expect((await repo.list()).map((d) => d.id)).toEqual([a.id, c.id, b.id]);
    const other = await side.person();
    expect(await other.list()).toEqual([]);
    expect(await other.get(a.id)).toBeUndefined();
    expect((await refusal(other.update(a.id, deck('Mine now')))).code).toBe('no_such_deck');
    // RTT-3: a delete of another person's deck deletes nothing, and says so (it used to answer as if it had worked).
    expect((await refusal(other.remove(a.id))).code).toBe('no_such_deck');
    expect(await repo.get(a.id)).toBeDefined();
  });

  it('refuses a save before the adult confirmation, and keeps the confirmation (AC-58)', async () => {
    const repo = await side.person(false);
    expect(await repo.adultConfirmed()).toBe(false);
    expect((await refusal(repo.create(deck('Too soon')))).code).toBe('adult_not_confirmed');
    await repo.confirmAdult();
    await repo.confirmAdult();
    expect(await repo.adultConfirmed()).toBe(true);
    expect((await repo.create(deck('Now'))).title).toBe('Now');
  });

  it("refuses the 51st deck with the database's sentence as it is, and still updates at 50 (no upsert)", async () => {
    const repo = await side.person();
    let first = '';
    for (let i = 0; i < 50; i++) {
      const d = await repo.create(deck(`Deck ${i + 1}`, 1));
      if (i === 0) first = d.id;
    }
    const r = await refusal(repo.create(deck('Deck 51', 1)));
    expect(r.code).toBe('deck_limit');
    expect(r.message).toBe(DECK_LIMIT_SENTENCE);
    expect((await repo.update(first, deck('Deck 1, edited', 1))).title).toBe('Deck 1, edited');
  });

  it('shows the changed cards on a shared link at once, and refuses an edit the database finds not kid-safe, naming the fields', async () => {
    const repo = await side.person();
    const d = await repo.create(deck('Shared deck'));
    const code = await repo.share(d.id);
    expect(code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{12}$/);
    expect(await repo.share(d.id)).toBe(code);
    await repo.update(d.id, deck('Shared deck', 6, { cards: cards(6, 'Changed') }));
    expect(await repo.shared(code)).toMatchObject({ status: 'ok', title: 'Shared deck', cards: cards(6, 'Changed') });
    const r = await refusal(repo.update(d.id, deck('Shared deck', 6, { cards: [{ t: 'Fine' }, { t: `A ${side.term} card` }, ...cards(4)] })));
    expect(r.code).toBe('not_kid_safe');
    expect(r.fields).toEqual([{ field: 'Card 2', category: 'profanity' }]);
    // The same edit of a deck that is not shared is the owner's own business (AC-11).
    const private_ = await repo.create(deck('Private'));
    expect((await repo.update(private_.id, deck('Private', 6, { cards: [{ t: `A ${side.term} card` }, ...cards(5)] }))).cards[0].t).toBe(`A ${side.term} card`);
    await repo.unshare(d.id);
    expect(await repo.shared(code)).toEqual({ status: 'not_found' });
  });

  it('answers each refusal of a share in a code the page words (AC-63 uses them; AC-58 the adult one)', async () => {
    const repo = await side.person();
    const few = await repo.create(deck('Few', 4));
    expect((await refusal(repo.share(few.id))).code).toBe('too_few_cards');
    const hidden = await repo.create(deck('Hidden'));
    await side.hide(hidden.id, 'reports');
    expect((await refusal(repo.share(hidden.id))).code).toBe('deck_hidden');
    const linked = await repo.create(deck('Linked', 6, { topic: 'see www.example.com' }));
    const r = await refusal(repo.share(linked.id));
    expect(r.code).toBe('bad_card');
    expect(r.fields).toEqual([{ field: 'Topic note', category: 'link' }]);
    const unsure = await side.person(false);
    expect((await refusal(unsure.share(few.id))).code).toBe('no_such_deck');
  });

  it('reads a hidden deck with its reason, and its link answers hidden', async () => {
    const repo = await side.person();
    const d = await repo.create(deck('Reported'));
    const code = await repo.share(d.id);
    await side.hide(d.id, 'reports');
    expect(await repo.get(d.id)).toMatchObject({ status: 'hidden', hiddenReason: 'reports', shareCode: code });
    expect(await repo.shared(code)).toEqual({ status: 'hidden' });
  });

  it('exports and deletes only the caller’s decks (AC-70)', async () => {
    const repo = await side.person();
    const other = await side.person();
    await repo.create(deck('One', 6, { topic: 'Note' }));
    await repo.create(deck('Two'));
    const keep = await other.create(deck('Not mine'));
    const shared = await repo.create(deck('Three'));
    const code = await repo.share(shared.id);
    const data = await repo.exportData();
    expect(data.format).toBe('share-a-deck-export-1');
    expect((data.person as Record<string, unknown>).adult_confirmed_at).toEqual(expect.any(String));
    const decks = data.decks as Record<string, unknown>[];
    expect(decks.map((d) => d.title).sort()).toEqual(['One', 'Three', 'Two']);
    const by = (t: string) => decks.find((d) => d.title === t);
    expect(by('One')).toMatchObject({ topic: 'Note', source: 'typed', shared: false, plays: 0 });
    expect(by('Three')).toMatchObject({ shared: true, share_code: code });
    expect(JSON.stringify(data)).not.toContain('Not mine');
    expect(await repo.deleteAll()).toBe(3);
    expect(await repo.list()).toEqual([]);
    expect(await repo.shared(code)).toEqual({ status: 'not_found' });
    expect(await other.get(keep.id)).toBeDefined();
    expect(await repo.deleteAll()).toBe(0);
  });

  it('takes the direction controls out of every text it reads (TR-sad-1, saved decks)', async () => {
    const repo = await side.person();
    const d = await repo.create(deck('\u202Etihs deck', 6, { topic: 'a \u202Ekcuf\u202C note', cards: [{ t: '\u202Etihs', h: '\u2067clue\u2069' }, ...cards(5)] }));
    expect(d.title).toBe('tihs deck');
    expect(d.topic).toBe('a kcuf note');
    expect(d.cards[0]).toEqual({ t: 'tihs', h: 'clue' });
    expect((await repo.list())[0].title).toBe('tihs deck');
  });
});

describe('the readers of the Data API’s answers', () => {
  it('reads a refusal from an error, with the fields from its detail (S3-2)', () => {
    const r = refusalOf({ message: 'not_kid_safe', details: '[{"field": "Title", "category": "hate"}]', hint: null }) as DeckRefusal;
    expect(r).toBeInstanceOf(DeckRefusal);
    expect(r.code).toBe('not_kid_safe');
    expect(r.fields).toEqual([{ field: 'Title', category: 'hate' }]);
    expect((refusalOf({ message: DECK_LIMIT_SENTENCE, hint: 'deck_limit' }) as DeckRefusal).message).toBe(DECK_LIMIT_SENTENCE);
    expect((refusalOf({ message: '', hint: 'deck_limit' }) as DeckRefusal).message).toBe(DECK_LIMIT_SENTENCE);
    expect(refusalOf({ message: 'permission denied for table decks' })).not.toBeInstanceOf(DeckRefusal);
    expect(refusalOf(null).message).toBe('The database did not answer.');
  });
  it('reads fields only as a list of { field, category }', () => {
    expect(flagsOf('not json')).toEqual([]);
    expect(flagsOf({ field: 'Title' })).toEqual([]);
    expect(flagsOf([{ field: 'Card 1', category: 'link' }, { field: 2 }, null, 'x'])).toEqual([{ field: 'Card 1', category: 'link' }]);
  });
  it('reads rows and cards defensively', () => {
    expect(cardsOf('x')).toEqual([]);
    expect(cardsOf([null, { t: ' ' }, { t: 'Cat', h: 5 }, { t: 'Dog', h: ' Barks ' }])).toEqual([{ t: 'Cat' }, { t: 'Dog', h: 'Barks' }]);
    const d = deckFromRow({ id: 'x', title: 'T', status: 'hidden', hidden_reason: 'odd', source: 'odd', cards: [] });
    expect(d).toMatchObject({ topic: '', source: 'typed', status: 'hidden', hiddenReason: 'admin', plays: 0, shareCode: null });
    expect(deckFromRow({ status: 'ok', hidden_reason: 'term' }).hiddenReason).toBeNull();
    expect(sharedFrom(null)).toEqual({ status: 'not_found' });
    expect(sharedFrom({ status: 'hidden', title: 'x' })).toEqual({ status: 'hidden' });
    expect(sharedFrom({ status: 'ok', title: '\u202Etihs', cards: [{ t: 'a' }] })).toEqual({ status: 'ok', title: 'tihs', topic: '', cards: [{ t: 'a' }], plays: 0 });
  });
});
