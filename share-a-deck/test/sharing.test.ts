/**
 * Milestone 5b's data side, the same calls against both sides of src/lib/sharing.ts and the deck repository's
 * `copyShared` (as test/deck-repository.test.ts does for 5a): the live classes on supabase-js, their requests answered
 * by test/pglite-rest.ts (a real Postgres holding migration 0001), and the in-memory ones over MemoryWorld. The link
 * calls (AC-64, AC-66, AC-69) go through a client that sends the anon key only; the admin's (AC-71 to AC-73) with the
 * admin's session. Also the reporter id (AC-66), the fixtures (section 4) and the readers of the admin's answers.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { DECK_LIMIT_SENTENCE } from '../src/core/limits';
import { CLIENT_OPTIONS, makePublicClient } from '../src/lib/supabase';
import { DeckRefusal, MemoryWorld, SupabaseDeckRepository, type DeckInput, type DeckRepository } from '../src/lib/repository';
import {
  adminDeckOf,
  adminPersonOf,
  adminReportOf,
  AdminRefusal,
  FIXTURE_HIDDEN,
  FIXTURE_OWNER,
  FIXTURE_SHARED,
  InMemoryAdmin,
  InMemoryPublicDecks,
  reportAnswer,
  seedFixtures,
  SupabaseAdmin,
  SupabasePublicDecks,
  type AdminApi,
  type PublicDecks,
} from '../src/lib/sharing';
import { randomReporter, REPORTER_KEY, ReporterId } from '../src/lib/reporter';
import { PgRest, tokenFor } from './pglite-rest';

const cards = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const deck = (title: string, n = 6, over: Partial<DeckInput> = {}): DeckInput => ({ title, topic: '', cards: cards(n), source: 'typed', ...over });
const hex = (n: number) => n.toString(16).padStart(32, '0');

interface Person {
  id: string;
  repo: DeckRepository;
  admin: AdminApi;
}

interface Side {
  name: string;
  person(adult?: boolean, email?: string): Promise<Person>;
  makeAdmin(id: string): Promise<void>;
  links(): PublicDecks;
  plays(id: string): Promise<number>;
}

let rest: PgRest;
let n = 0;
const linkRequests: { url: string; authorization: string | null; body: string }[] = [];
const nextId = () => `00000000-0000-4000-8000-${(0x5b0000 + ++n).toString(16).padStart(12, '0')}`;

const live: Side = {
  name: 'Supabase (PGlite stand-in)',
  async person(adult = true, email) {
    const id = nextId();
    await rest.addUser(id, email);
    const client = createClient('https://auth.hintwise.org', 'anon-key', { ...CLIENT_OPTIONS, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(id) });
    const repo = new SupabaseDeckRepository(client);
    if (adult) await repo.confirmAdult();
    else await client.rpc('touch_person');
    return { id, repo, admin: new SupabaseAdmin(client) };
  },
  async makeAdmin(id) {
    await rest.su('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  },
  links() {
    // The client main.ts builds, with the stand-in's fetch; every request is recorded with what it carried (AC-66).
    const inner = rest.fetch();
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      linkRequests.push({ url: String(input), authorization: h.get('authorization'), body: typeof init?.body === 'string' ? init.body : '' });
      return inner(input, init);
    }) as typeof fetch;
    return new SupabasePublicDecks(makePublicClient('https://auth.hintwise.org', 'anon-key', spy));
  },
  async plays(id) {
    return (await rest.su<{ plays: number }>('select plays from app_share_a_deck.decks where id = $1', [id]))[0].plays;
  },
};

const world = new MemoryWorld();
const memory: Side = {
  name: 'in memory',
  async person(adult = true, email) {
    const id = nextId();
    world.addPerson(id, adult);
    if (email) world.people.get(id)!.email = email;
    return { id, repo: world.repository(id), admin: new InMemoryAdmin(world, id) };
  },
  async makeAdmin(id) {
    world.admins.add(id);
  },
  links: () => new InMemoryPublicDecks(world),
  async plays(id) {
    return world.decks.get(id)!.plays;
  },
};

beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);

async function refusal<E extends Error>(p: Promise<unknown>, kind: new (...a: never[]) => E): Promise<E> {
  try {
    await p;
  } catch (e) {
    if (e instanceof kind) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

describe.each([live, memory])('links and the admin: $name', (side) => {
  it('opens a shared deck by its code, counts a play, and knows a missing code (AC-64, AC-69)', async () => {
    const a = await side.person();
    const d = await a.repo.create(deck('Weather', 6, { topic: 'Grade 2', cards: [{ t: 'Rain', h: 'Wet' }, ...cards(5)] }));
    const code = await a.repo.share(d.id);
    const links = side.links();
    expect(await links.shared(code)).toEqual({ status: 'ok', title: 'Weather', topic: 'Grade 2', cards: [{ t: 'Rain', h: 'Wet' }, ...cards(5)], plays: 0 });
    await links.countPlay(code);
    expect(await side.plays(d.id)).toBe(1);
    expect((await links.shared(code)).status === 'ok' && (await links.shared(code) as { plays: number }).plays).toBe(1);
    expect(await links.shared('zzzzzzzzzzzz')).toEqual({ status: 'not_found' });
    await links.countPlay('zzzzzzzzzzzz');
    // A deck that is no longer shared answers as a missing one, the same words on the page (AC-67).
    await a.repo.unshare(d.id);
    expect(await links.shared(code)).toEqual({ status: 'not_found' });
  });

  it('takes a report once per device, hides the deck at the third reporter, and then says it is under review (AC-66)', async () => {
    const a = await side.person();
    const d = await a.repo.create(deck('Reported'));
    const code = await a.repo.share(d.id);
    const links = side.links();
    expect(await links.report(code, hex(1), 'unsafe', 'Rude word on card 3')).toBe('sent');
    expect(await links.report(code, hex(1), 'spam', null)).toBe('already_reported');
    expect(await links.report(code, hex(2), 'personal_info', null)).toBe('sent');
    expect((await links.shared(code)).status).toBe('ok');
    expect(await links.report(code, hex(3), 'other', '  ')).toBe('sent');
    expect(await links.shared(code)).toEqual({ status: 'hidden' });
    expect(await links.report(code, hex(4), 'unsafe', null)).toBe('under_review');
    expect(await links.report('zzzzzzzzzzzz', hex(4), 'unsafe', null)).toBe('not_found');
    await expect(links.report(code, 'not-hex', 'unsafe', null)).rejects.toThrow();
    await expect(links.report(code, hex(5), 'unsafe', 'x'.repeat(201))).rejects.toThrow();
    // The owner sees it hidden for reports (AC-60, AC-67).
    expect(await a.repo.get(d.id)).toMatchObject({ status: 'hidden', hiddenReason: 'reports' });
  });

  it('makes my own copy: "Copy of" cut to 60, private, the cards and the note kept (AC-68)', async () => {
    const a = await side.person();
    const long = 'L'.repeat(58);
    const d = await a.repo.create(deck(long, 7, { topic: 'Kept note', cards: [{ t: 'One', h: 'Clue' }, ...cards(6)] }));
    const code = await a.repo.share(d.id);
    const b = await side.person();
    const id = await b.repo.copyShared(code);
    const copy = (await b.repo.get(id))!;
    expect(copy).toMatchObject({ title: `Copy of ${long}`.slice(0, 60), topic: 'Kept note', source: 'copied', shareCode: null, status: 'ok', plays: 0 });
    expect(copy.title).toHaveLength(60);
    expect(copy.cards).toEqual([{ t: 'One', h: 'Clue' }, ...cards(6)]);
    expect(await a.repo.get(id)).toBeUndefined();
    expect((await refusal(b.repo.copyShared('zzzzzzzzzzzz'), DeckRefusal)).code).toBe('not_found');
    const child = await side.person(false);
    expect((await refusal(child.repo.copyShared(code), DeckRefusal)).code).toBe('adult_not_confirmed');
    const links = side.links();
    for (let i = 1; i <= 3; i++) await links.report(code, hex(100 + i), 'spam', null);
    expect((await refusal(b.repo.copyShared(code), DeckRefusal)).code).toBe('deck_hidden');
  });

  it('refuses the 51st deck by copy with the database sentence (AC-68)', async () => {
    const a = await side.person();
    const d = await a.repo.create(deck('Source'));
    const code = await a.repo.share(d.id);
    const b = await side.person();
    for (let i = 0; i < 50; i++) await b.repo.create(deck(`D${i}`, 1));
    const r = await refusal(b.repo.copyShared(code), DeckRefusal);
    expect(r.code).toBe('deck_limit');
    expect(r.message).toBe(DECK_LIMIT_SENTENCE);
  });

  it('refuses every admin call to a person who is not an admin (AC-71)', async () => {
    const p = await side.person();
    for (const call of [() => p.admin.stats(), () => p.admin.users(), () => p.admin.reports(), () => p.admin.hide('00000000-0000-4000-8000-000000000000'), () => p.admin.addTerm('quuxly', 'profanity')]) {
      expect((await refusal(call(), AdminRefusal)).code).toBe('not_admin');
    }
  });

  it('gives an admin the people, the summary, the reports and each action (AC-72, AC-73)', async () => {
    const admin = await side.person(true, `admin${n}@example.com`);
    await side.makeAdmin(admin.id);
    const ownerEmail = `owner-${side.name.length}-${n}@example.com`;
    const owner = await side.person(true, ownerEmail);
    const d = await owner.repo.create(deck('Look here', 6, { topic: 'A note' }));
    const code = await owner.repo.share(d.id);
    const links = side.links();
    await links.report(code, hex(201), 'unsafe', 'Card 2 is rude');
    await links.report(code, hex(202), 'spam', null);
    const people = await admin.admin.users();
    expect(people.find((p) => p.userId === owner.id)).toMatchObject({ email: ownerEmail, decks: 1, shared: 1, sharingBlocked: false });
    expect(people.map((p) => p.userId)).toContain(admin.id);
    const stats = await admin.admin.stats();
    expect(stats.people).toBeGreaterThanOrEqual(2);
    expect(stats.openReports).toBeGreaterThanOrEqual(2);
    const row = (await admin.admin.reports()).find((r) => r.deckId === d.id)!;
    expect(row).toMatchObject({ title: 'Look here', cards: 6, status: 'ok', hiddenReason: null, openReports: 2, ownerId: owner.id, ownerEmail, ownerBlocked: false });
    expect([...row.reasons].sort()).toEqual(['spam', 'unsafe']);
    const view = await admin.admin.deck(d.id);
    expect(view).toMatchObject({ id: d.id, title: 'Look here', topic: 'A note', status: 'ok', shared: true, ownerId: owner.id });
    expect(view.cards).toEqual(cards(6));
    expect(view.reports.map((r) => [r.reason, r.note])).toEqual([
      ['unsafe', 'Card 2 is rude'],
      ['spam', null],
    ]);
    await admin.admin.hide(d.id);
    expect(await links.shared(code)).toEqual({ status: 'hidden' });
    expect((await admin.admin.reports()).find((r) => r.deckId === d.id)).toMatchObject({ status: 'hidden', hiddenReason: 'admin' });
    await admin.admin.restore(d.id);
    expect((await links.shared(code)).status).toBe('ok');
    // Restored: its reports are dismissed, so it leaves the list.
    expect((await admin.admin.reports()).find((r) => r.deckId === d.id)).toBeUndefined();
    await links.report(code, hex(203), 'other', 'Note to dismiss');
    expect(await admin.admin.dismiss(d.id)).toBe(1);
    expect((await admin.admin.deck(d.id)).reports).toEqual([]);
    expect(await admin.admin.block(owner.id)).toBe(1);
    expect(await links.shared(code)).toEqual({ status: 'not_found' });
    expect((await admin.admin.users()).find((p) => p.userId === owner.id)).toMatchObject({ sharingBlocked: true, shared: 0 });
    expect((await refusal(owner.repo.share(d.id), DeckRefusal)).code).toBe('sharing_blocked');
    await admin.admin.unblock(owner.id);
    expect((await admin.admin.users()).find((p) => p.userId === owner.id)!.sharingBlocked).toBe(false);
    await owner.repo.share(d.id);
    await admin.admin.remove(d.id);
    expect(await owner.repo.get(d.id)).toBeUndefined();
    expect((await refusal(admin.admin.deck(d.id), AdminRefusal)).code).toBe('not_found');
    expect((await refusal(admin.admin.block('00000000-0000-4000-8000-0000000000ff'), AdminRefusal)).code).toBe('not_found');
  });

  it('adds a blocked term that hides a shared deck, refuses a one-letter term, and removes it (AC-73, S3-1)', async () => {
    const admin = await side.person();
    await side.makeAdmin(admin.id);
    const owner = await side.person();
    const word = `quux${n}ly`.replace(/\d/g, 'q');
    const d = await owner.repo.create(deck('Odd words', 6, { cards: [{ t: `A ${word} thing` }, ...cards(5)] }));
    const code = await owner.repo.share(d.id);
    const added = await admin.admin.addTerm(word.toUpperCase(), 'profanity');
    expect(added).toEqual({ term: word, hidden: 1 });
    expect(await side.links().shared(code)).toEqual({ status: 'hidden' });
    expect((await owner.repo.get(d.id))!.hiddenReason).toBe('term');
    expect((await admin.admin.addTerm(word, 'profanity')).hidden).toBe(0);
    expect((await refusal(admin.admin.addTerm('a', 'profanity'), AdminRefusal)).code).toBe('bad_term');
    expect((await refusal(admin.admin.addTerm('fine words', 'nope' as never), AdminRefusal)).code).toBe('bad_category');
    expect(await admin.admin.removeTerm(word)).toEqual({ term: word, removed: true });
    expect(await admin.admin.removeTerm(word)).toEqual({ term: word, removed: false });
  });
});

describe('the link calls carry no person (AC-64, AC-66)', () => {
  it('sends the anon key only, and a report holds the code, the device id, the reason and the note, nothing else', () => {
    expect(linkRequests.length).toBeGreaterThan(5);
    for (const r of linkRequests) {
      expect(r.authorization).toBe('Bearer anon-key');
      expect(r.url).toMatch(/^https:\/\/auth\.hintwise\.org\/rest\/v1\/rpc\/(shared_deck|report_deck|count_play)$/);
    }
    const report = linkRequests.find((r) => r.url.endsWith('report_deck'))!;
    expect(Object.keys(JSON.parse(report.body)).sort()).toEqual(['code', 'note', 'reason', 'reporter']);
  });
});

describe('the readers of the answers', () => {
  it('reads report_deck’s answers, and anything else is an error', () => {
    expect(reportAnswer({ ok: true })).toBe('sent');
    for (const c of ['already_reported', 'under_review', 'not_found'] as const) expect(reportAnswer({ ok: false, code: c })).toBe(c);
    expect(() => reportAnswer({ ok: false, code: 'bad_request' })).toThrow('bad_request');
    expect(() => reportAnswer(null)).toThrow('no answer');
  });

  it('reads the admin rows, taking direction controls out of every text (TR-sad-1)', () => {
    expect(adminPersonOf({ user_id: 'u', email: '\u202Eevil@x.com', display_name: null, first_seen: 't1', last_seen: 't2', decks: '3', shared: 1, share_blocked_at: 't3' })).toEqual({
      userId: 'u',
      email: 'evil@x.com',
      name: '',
      firstSeen: 't1',
      lastSeen: 't2',
      decks: 3,
      shared: 1,
      sharingBlocked: true,
    });
    expect(adminReportOf({ deck_id: 'd', title: '\u202Etihs', cards: 5, status: 'hidden', hidden_reason: 'weird', open_reports: 3, reasons: ['unsafe', 7], owner_sharing_blocked: true })).toMatchObject({
      title: 'tihs',
      status: 'hidden',
      hiddenReason: 'admin',
      reasons: ['unsafe'],
      ownerBlocked: true,
      lastReport: null,
    });
    expect(adminReportOf({ status: 'ok', hidden_reason: 'term' })).toMatchObject({ status: 'ok', hiddenReason: null, title: '', cards: 0 });
    const v = adminDeckOf({ deck: { id: 'd', title: 'T', topic: '\u202Eeton', cards: [{ t: '\u202Etihs', h: 'x' }, 'bad'], status: 'ok', shared: true, plays: 2 }, reports: [{ reason: 'spam', note: '\u202Eeton', created_at: 't' }, null] });
    expect(v).toMatchObject({ topic: 'eton', cards: [{ t: 'tihs', h: 'x' }], shared: true, plays: 2, reports: [{ reason: 'spam', note: 'eton', createdAt: 't' }] });
    expect(adminDeckOf({})).toMatchObject({ id: '', cards: [], reports: [] });
  });

  it('turns an error or an empty answer of the live calls into an error', async () => {
    const failing = { rpc: async () => ({ data: null, error: { message: 'boom' } }) };
    const empty = { rpc: async () => ({ data: null, error: null }) };
    const links = new SupabasePublicDecks(failing);
    await expect(links.shared('ember777cake')).rejects.toThrow('boom');
    await expect(links.report('ember777cake', hex(1), 'spam', null)).rejects.toThrow('boom');
    await expect(links.countPlay('ember777cake')).rejects.toThrow('boom');
    await expect(new SupabaseAdmin(failing).stats()).rejects.toThrow('boom');
    await expect(new SupabaseAdmin(empty).stats()).rejects.toThrow('no answer');
    const odd = { rpc: async () => ({ data: { ok: true }, error: null }) };
    expect(await new SupabaseAdmin(odd).users()).toEqual([]);
    expect(await new SupabaseAdmin(odd).reports()).toEqual([]);
    expect(await new SupabaseAdmin(odd).dismiss('x')).toBe(0);
    expect(await new SupabaseAdmin({ rpc: async () => ({ data: { ok: false }, error: null }) }).hide('x').catch((e: AdminRefusal) => e.code)).toBe('failed');
  });
});

describe('the reporter id (AC-66)', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { m, s: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } };
  };

  it('is made at the first report and never before, 128 random bits, kept under share-a-deck.reporter', () => {
    const { m, s } = store();
    const r = new ReporterId(() => s);
    expect(r.peek()).toBeNull();
    expect(m.size).toBe(0);
    const id = r.get();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(m.get(REPORTER_KEY)).toBe(id);
    expect(new ReporterId(() => s).get()).toBe(id);
    expect(randomReporter((b) => b.fill(255))).toBe('f'.repeat(32));
    expect(randomReporter()).not.toBe(randomReporter());
  });

  it('is held in page memory when the storage is blocked, and a bad stored value is replaced', () => {
    const blocked = new ReporterId(() => {
      throw new Error('SecurityError');
    }, () => hex(9));
    expect(blocked.peek()).toBeNull();
    expect(blocked.get()).toBe(hex(9));
    expect(blocked.get()).toBe(hex(9));
    const none = new ReporterId(() => null, () => hex(10));
    expect(none.get()).toBe(hex(10));
    const { m, s } = store();
    m.set(REPORTER_KEY, 'not an id');
    expect(new ReporterId(() => s, () => hex(11)).get()).toBe(hex(11));
    const forgetful = { getItem: () => null, setItem: () => undefined };
    const r = new ReporterId(() => forgetful, () => hex(12));
    expect(r.get()).toBe(hex(12));
    expect(r.peek()).toBe(hex(12));
  });
});

describe('the fixture decks (section 4)', () => {
  it('seeds the shared deck and the one hidden by three reports, owned by the fake person, once', async () => {
    const w = new MemoryWorld();
    seedFixtures(w);
    seedFixtures(w);
    const links = new InMemoryPublicDecks(w);
    const shared = await links.shared(FIXTURE_SHARED);
    expect(shared).toMatchObject({ status: 'ok', title: 'Sample class deck', plays: 0 });
    expect(shared.status === 'ok' && shared.cards).toHaveLength(12);
    expect(await links.shared(FIXTURE_HIDDEN)).toEqual({ status: 'hidden' });
    expect(w.reports.filter((r) => !r.dismissedAt)).toHaveLength(3);
    const mine = await w.repository(FIXTURE_OWNER).list();
    expect(mine.map((d) => [d.title, d.status, d.hiddenReason])).toEqual(
      expect.arrayContaining([
        ['Sample class deck', 'ok', null],
        ['Reported deck', 'hidden', 'reports'],
      ]),
    );
    expect(await w.repository(FIXTURE_OWNER).adultConfirmed()).toBe(true);
  });
});
