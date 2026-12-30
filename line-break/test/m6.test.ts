// @vitest-environment jsdom
/**
 * Milestone 6 in the page (jsdom), with fakes for the class calls, the instructor's calls and `/api/answers`:
 * - AC-29: the routes `#/teach`, `#/teach/<class id>` and `#/class/<code>`.
 * - AC-68: `#/teach` signed out and signed in (make a class link, "Copy link", the empty state, delete with one
 *   confirmation).
 * - AC-69: a class link (the name, a nickname from the lists, "Another name", the note, "Join", no text field; a taken
 *   nickname, a full class, a class that is not here), the line on every screen, "Leave class", and About.
 * - AC-70: the reveal in a class (the class's fields, `class_only`, the class's histogram, `not_member`, a GET with the
 *   class), and a change of person (AC-50: nothing of A's class reaches B).
 * - AC-71: one class's results (the table from the breaks, Optimal, Remove, Download CSV, the box that scrolls).
 * - AC-72 to AC-74 in the page: "Share" and "Save picture" under a reveal, and the sounds of a level.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, clickWord, control, FakeApi, FakeStorage, flush, go, mount, type Page } from './helpers/page';
import { storedSignIn } from '../src/lib/stored-session';
import { FakeServer } from './helpers/account';
import { parseRoute, hrefOf } from '../src/core/router';
import { levelById, LEVELS, solutionOf } from '../src/levels';
import { SET_KEY, SET_OPTIMUM, RULE_PARAGRAPHS } from '../src/levels/world4';
import { ADJECTIVES, nicknameOf, NOUNS } from '../src/core/nicknames';
import { binsOf } from '../src/core/histogram';
import { CLASS_KEY, classKey, memberHash } from '../src/lib/class-store';
import type { ClassApi, ClassCall } from '../src/lib/class-api';
import type { ClassResults, ClassRow, TeachApi } from '../src/lib/teach-api';
import { AccountError } from '../src/lib/account-api';
import type { Histogram, PostAnswer } from '../src/lib/answers-api';
import { CLASS_TEXT as JOIN_TEXT, NAME_TRIES } from '../src/ui/class';
import { CLASS_TEXT } from '../src/ui/histogram';
import { csvIo, TEACH_TEXT } from '../src/ui/teach';
import { mountLazyTeach } from '../src/ui/app';
import { renderShare, REVOKE_MS, SHARE_TEXT } from '../src/ui/share';
import { STORED, renderAbout } from '../src/ui/about';
import { classDeletedDone, classKeptAsk, classKeptAskDelete, classKeptDone, classUnknownDone, io as meIo, ME_TEXT, OFFLINE_RETRY } from '../src/ui/me';
import { localDevice } from '../src/lib/device';
import { mountSoundButton, Sound, type SoundName } from '../src/lib/sound';
import type { ShareFacts } from '../src/core/share';

const ANN = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com', name: 'Ann' };
const BOB = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', name: 'Bob' };
const CODE = 'abcdefgh';
const L1 = levelById('w1-01')!;
const S1 = solutionOf(L1);
const CLASS_ID = '1a1b1c1d-2222-4333-8444-55555555555e';
const DEVICE = 'd'.repeat(32);

let page: Page | null = null;
beforeEach(() => {
  window.scrollTo = () => undefined;
});
afterEach(() => {
  page?.app.destroy();
  page = null;
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

/** A fake of a member's class calls: one class, its members by hash and their pairs. */
class FakeClasses implements ClassApi {
  name: string | null = 'Period 3';
  members = new Map<string, { adjective: number; noun: number }>();
  taken = new Set<string>();
  full = false;
  down = false;
  preview = false;
  /** Joins whose reply is lost: the member is made, and the page hears "unavailable". */
  lostReplies = 0;
  calls: string[] = [];
  async info(code: string): Promise<ClassCall<{ name: string }>> {
    this.calls.push(`info ${code}`);
    if (this.preview) return { kind: 'preview' };
    if (this.down) return { kind: 'unavailable' };
    return this.name !== null && code === CODE ? { kind: 'ok', value: { name: this.name } } : { kind: 'error', code: 'not_found' };
  }
  async join(code: string, hash: string, adjective: number, noun: number): Promise<ClassCall<{ adjective: number; noun: number }>> {
    this.calls.push(`join ${code} ${hash} ${adjective} ${noun}`);
    if (this.down) return { kind: 'unavailable' };
    if (this.name === null || code !== CODE) return { kind: 'error', code: 'not_found' };
    const had = this.members.get(hash);
    if (had) return { kind: 'ok', value: had };
    if (this.full) return { kind: 'error', code: 'full' };
    if (this.taken.has(`${adjective}:${noun}`)) return { kind: 'error', code: 'name_taken' };
    this.members.set(hash, { adjective, noun });
    if (this.lostReplies > 0) {
      this.lostReplies--;
      return { kind: 'unavailable' };
    }
    return { kind: 'ok', value: { adjective, noun } };
  }
  async leave(code: string, hash: string): Promise<ClassCall<Record<string, never>>> {
    this.calls.push(`leave ${code} ${hash}`);
    if (this.down) return { kind: 'unavailable' };
    return this.members.delete(hash) ? { kind: 'ok', value: {} } : { kind: 'error', code: 'not_found' };
  }
}

/** A sequence of random numbers in [0, 1) the page draws its nicknames from. */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};
const pairText = (a: number, n: number) => nicknameOf(a, n) as string;

function classPage(hash: string, classes = new FakeClasses(), api = new FakeApi(), random = seq(0.5 / 64, 0.5 / 64, 3.5 / 64, 4.5 / 64), storage = new FakeStorage()) {
  const p = mount(hash, storage, api, undefined, { classApi: classes, random });
  page = p;
  return { p, classes, api, storage };
}
const bar = () => document.querySelector('.class-bar') as HTMLElement;
const settle = async () => {
  for (let k = 0; k < 6; k++) await flush();
};

describe('AC-29: the routes of milestone 6', () => {
  it('parses #/teach, a class’s results and a class link, and writes their links', () => {
    expect(parseRoute('#/teach')).toEqual({ name: 'teach' });
    expect(parseRoute(`#/teach/${CLASS_ID}`)).toEqual({ name: 'teach', classId: CLASS_ID });
    expect(parseRoute(`#/class/${CODE}`)).toEqual({ name: 'class', code: CODE });
    for (const bad of ['#/teach/', '#/teach/123', `#/teach/${CLASS_ID.toUpperCase()}`, '#/class/', '#/class/ABC', '#/class/a-b', `#/class/${'a'.repeat(17)}`]) expect(parseRoute(bad)).toEqual({ name: 'notfound' });
    expect(hrefOf({ name: 'teach' })).toBe('#/teach');
    expect(hrefOf({ name: 'teach', classId: CLASS_ID })).toBe(`#/teach/${CLASS_ID}`);
    expect(hrefOf({ name: 'class', code: CODE })).toBe(`#/class/${CODE}`);
  });
});

describe('AC-69: a class link', () => {
  it('shows the class name, a nickname from the lists, “Another name”, the note, “Join”, and no text field', async () => {
    const { classes } = classPage(`#/class/${CODE}`);
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('Join the class Period 3');
    expect(document.title).toBe('Class · Line Break');
    const nick = document.querySelector('.nickname')?.textContent ?? '';
    expect(nick).toBe(pairText(0, 0));
    const [a, n] = nick.toLowerCase().split(' ');
    expect(ADJECTIVES).toContain(a);
    expect(NOUNS).toContain(n);
    expect(document.querySelector('main')?.textContent).toContain(JOIN_TEXT.sees);
    expect(document.querySelector('main')?.textContent).toContain(JOIN_TEXT.keeps);
    // Manager's observation 3.
    expect(document.querySelector('main')?.textContent).toContain(JOIN_TEXT.before);
    expect(all('main input, main textarea, main [contenteditable]')).toEqual([]);
    control('Another name').click();
    expect(document.querySelector('.nickname')?.textContent).toBe(pairText(3, 4));
    // R6.1-6: the new name is in a polite live region holding the name's line alone (not the button), so it is heard.
    const say = document.querySelector('.nickname')?.closest('[aria-live]') as HTMLElement;
    expect(say.getAttribute('aria-live')).toBe('polite');
    expect(say.getAttribute('aria-atomic')).toBe('true');
    expect(say.textContent).toBe(`Your nickname: ${pairText(3, 4)}`);
    expect(classes.calls).toEqual([`info ${CODE}`]);
    expect(bar().hidden).toBe(true);
  });

  it('joins with the member hash (SHA-256 of the device id and the code) and the pair, then every screen shows the class and the nickname', async () => {
    const { p, classes } = classPage(`#/class/${CODE}`);
    await settle();
    control('Join').click();
    await settle();
    const hash = memberHash(DEVICE, CODE);
    expect(classes.calls.at(-1)).toBe(`join ${CODE} ${hash} 0 0`);
    expect(document.querySelector('h1')?.textContent).toBe('Class: Period 3');
    expect(document.activeElement).toBe(document.querySelector('h1'));
    expect(bar().textContent).toContain(`In class Period 3: ${pairText(0, 0)}`);
    // Manager's observation 2: the sentence is one run, so a narrow screen does not split it at the name.
    expect(bar().querySelector('.class-what')?.textContent).toBe(`In class Period 3: ${pairText(0, 0)}`);
    expect(control('Leave class', bar())).toBeTruthy();
    for (const hash2 of ['#/', '#/level/w1-01', '#/about', '#/me', '#/nowhere']) {
      go(hash2);
      expect(bar().hidden).toBe(false);
      expect(bar().textContent).toContain(`In class Period 3: ${pairText(0, 0)}`);
    }
    expect(JSON.parse(p.storage.map.get(CLASS_KEY) ?? 'null')).toEqual({ code: CODE, name: 'Period 3', adjective: 0, noun: 0, hash, levels: {} });
    // the class link again: already in it
    go(`#/class/${CODE}`);
    await settle();
    expect(document.querySelector('main')?.textContent).toContain(`You are in this class as ${pairText(0, 0)}.`);
  });

  it('a taken nickname gets another one to join with; after NAME_TRIES taken it asks to press Join again', async () => {
    const classes = new FakeClasses();
    classes.taken.add('0:0');
    classPage(`#/class/${CODE}`, classes);
    await settle();
    control('Join').click();
    await settle();
    expect(classes.calls.filter((c) => c.startsWith('join')).map((c) => c.split(' ').slice(3).join(':'))).toEqual(['0:0', '3:4']);
    expect(bar().textContent).toContain(pairText(3, 4));
    // every pair taken: the page stops after NAME_TRIES and says so
    page?.app.destroy();
    const all2 = new FakeClasses();
    for (let a = 0; a < 64; a++) for (let n = 0; n < 64; n++) all2.taken.add(`${a}:${n}`);
    classPage(`#/class/${CODE}`, all2, new FakeApi(), Math.random);
    await settle();
    control('Join').click();
    await settle();
    expect(all2.calls.filter((c) => c.startsWith('join'))).toHaveLength(NAME_TRIES);
    expect(document.querySelector('.join-status')?.textContent).toBe(JOIN_TEXT.taken);
    expect(control('Join').getAttribute('aria-disabled')).toBe('false');
  });

  it('a full class says “This class is full.”; a class that is not here, a code of the wrong form, a failure and the preview are said', async () => {
    const classes = new FakeClasses();
    classes.full = true;
    classPage(`#/class/${CODE}`, classes);
    await settle();
    control('Join').click();
    await settle();
    expect(document.querySelector('.join-status')?.textContent).toBe('This class is full.');
    page?.app.destroy();
    classPage('#/class/zzzzzzzz');
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('That class is not here.');
    page?.app.destroy();
    const { classes: c2 } = classPage('#/class/abc');
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('That class is not here.');
    expect(c2.calls).toEqual([]);
    page?.app.destroy();
    const down = new FakeClasses();
    down.down = true;
    classPage(`#/class/${CODE}`, down);
    await settle();
    expect(document.querySelector('main')?.textContent).toContain('Could not reach the class. Try again.');
    down.down = false;
    control('Try again').click();
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('Join the class Period 3');
    // a failure at Join: said, Join stays
    down.down = true;
    control('Join').click();
    await settle();
    expect(document.querySelector('.join-status')?.textContent).toContain('Could not reach the class. Try again.');
    down.down = false;
    control('Try again').click();
    await settle();
    expect(bar().textContent).toContain('In class Period 3');
    page?.app.destroy();
    const pv = new FakeClasses();
    pv.preview = true;
    classPage(`#/class/${CODE}`, pv);
    await settle();
    expect(document.querySelector('main')?.textContent).toContain(JOIN_TEXT.preview);
    // the class deleted between the name and Join
    page?.app.destroy();
    const gone = new FakeClasses();
    classPage(`#/class/${CODE}`, gone);
    await settle();
    gone.name = null;
    control('Join').click();
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('That class is not here.');
  });

  it('a member of another class is asked to leave it first', async () => {
    const storage = new FakeStorage();
    storage.map.set(CLASS_KEY, JSON.stringify({ code: 'zzzzzzzz', name: 'Other', adjective: 1, noun: 1, hash: 'e'.repeat(64), levels: {} }));
    classPage(`#/class/${CODE}`, new FakeClasses(), new FakeApi(), seq(0), storage);
    await settle();
    expect(document.querySelector('main')?.textContent).toContain(JOIN_TEXT.other);
    expect(all('main button').map((b) => b.textContent)).not.toContain('Join');
  });

  it('“Leave class”: one confirmation, then the member is removed and the line says so; a failure is said', async () => {
    const { classes, storage } = classPage(`#/class/${CODE}`);
    await settle();
    control('Join').click();
    await settle();
    go('#/');
    control('Leave class', bar()).click();
    expect(bar().textContent).toContain(`Leave the class Period 3? ${JOIN_TEXT.leaveAsk}`);
    expect(document.activeElement?.textContent).toBe('Yes, leave the class');
    control('Stay', bar()).click();
    expect(bar().textContent).not.toContain('Leave the class Period 3?');
    expect(classes.members.size).toBe(1);
    control('Leave class', bar()).click();
    classes.down = true;
    control('Yes, leave the class', bar()).click();
    await settle();
    expect(bar().textContent).toContain('Could not reach the class. Try again.');
    expect(storage.map.has(CLASS_KEY)).toBe(true);
    classes.down = false;
    control('Yes, leave the class', bar()).click();
    await settle();
    expect(classes.calls.at(-1)).toBe(`leave ${CODE} ${memberHash(DEVICE, CODE)}`);
    expect(classes.members.size).toBe(0);
    expect(storage.map.has(CLASS_KEY)).toBe(false);
    expect(bar().textContent).toBe(JOIN_TEXT.left);
    // already removed by the instructor: leaving still forgets it here
    page?.app.destroy();
    const c3 = new FakeClasses();
    classPage(`#/class/${CODE}`, c3);
    await settle();
    control('Join').click();
    await settle();
    c3.members.clear();
    control('Leave class', bar()).click();
    control('Yes, leave the class', bar()).click();
    await settle();
    expect(bar().textContent).toBe(JOIN_TEXT.left);
  });

  it('another tab’s join or leave is followed (the storage event)', async () => {
    const { storage } = classPage('#/');
    expect(bar().hidden).toBe(true);
    storage.map.set(CLASS_KEY, JSON.stringify({ code: CODE, name: 'Period 3', adjective: 2, noun: 2, hash: 'e'.repeat(64), levels: {} }));
    window.dispatchEvent(new StorageEvent('storage', { key: CLASS_KEY }));
    expect(bar().textContent).toContain(`In class Period 3: ${pairText(2, 2)}`);
    storage.map.delete(CLASS_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: 'line-break:other' }));
    expect(bar().textContent).toContain('In class Period 3');
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(bar().hidden).toBe(true);
  });

  it('About covers instructors’ classes, class members (only the instructor can remove one once storage is cleared), the class kept in this browser and the sound choice', () => {
    const text = renderAbout().textContent ?? '';
    for (const s of [STORED.classes, STORED.members, STORED.classNote, STORED.sound]) expect(text).toContain(s);
    expect(STORED.members).toContain('Once this browser’s storage is cleared, only the instructor can remove the member.');
    expect(STORED.members).toContain('“Leave class”');
    expect(STORED.processors).toContain('the classes with their members and answers');
    expect(STORED.export).toContain('members: their nicknames as two word numbers');
  });
});

describe('AC-70: the reveal in a class', () => {
  const hist = (scores: { score: number; count: number }[]): Histogram => ({ optimum: S1.optimum.total, greedy: S1.greedyTotal, bins: binsOf(S1.optimum.total, S1.greedyTotal, scores), scores, count: scores.reduce((s, x) => s + x.count, 0), moves: [], omitted: 0, drawn: scores.length });
  const posted = (over: Partial<PostAnswer> = {}): PostAnswer => ({ ...hist([{ score: S1.optimum.total, count: 3 }, { score: S1.greedyTotal, count: 9 }]), recorded: true, score: S1.optimum.total, betterThan: 75, ...over });
  const classHist = hist([{ score: S1.optimum.total, count: 1 }, { score: S1.greedyTotal, count: 2 }]);

  async function joined(api = new FakeApi(), storage = new FakeStorage()) {
    const r = classPage(`#/class/${CODE}`, new FakeClasses(), api, seq(0.5 / 64), storage);
    await settle();
    control('Join').click();
    await settle();
    return r;
  }
  const solve = (answer: readonly number[] = S1.optimum.answer) => {
    for (const k of answer) clickWord(k - 1);
    control('Set it').click();
  };

  it('a first answer in the class goes with the class’s fields, and the class’s histogram is drawn beside everyone’s', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted({ class_recorded: true, class: classHist }) } };
    const { p } = await joined(api);
    go('#/level/w1-01');
    solve();
    await settle();
    expect(api.posts).toHaveLength(1);
    expect(api.postClasses).toEqual([{ code: CODE, member: memberHash(DEVICE, CODE), only: false }]);
    expect(api.posts[0]).toEqual({ key: L1.key, answer: S1.optimum.answer, moves: S1.optimum.answer.length, hash: p.ctx.device.hashFor(L1.key) });
    const box = document.querySelector('.class-histogram') as HTMLElement;
    expect(box.querySelector('h3')?.textContent).toBe('Your class');
    expect(box.querySelector('.hist-facts')?.textContent).toContain('Better than 66% of your class');
    expect(box.querySelectorAll('.score-bars li.you')).toHaveLength(1);
    expect(document.querySelector('.class-slot')?.textContent).toContain(CLASS_TEXT.onlyFirst);
    expect(document.querySelector('.histogram:not(.class-histogram) .hist-facts')?.textContent).toContain('Better than 75% of players');
    expect(p.ctx.classes.first(L1.key)?.state).toBe('recorded');
    // a second setting: nothing more is posted, and the later reveal reads both histograms with one GET
    api.auto = { get: { kind: 'ok', body: { ...hist([{ score: S1.optimum.total, count: 4 }]), class: classHist } } };
    control('Try again').click();
    control('Set it').click();
    await settle();
    expect(api.posts).toHaveLength(1);
    expect(api.getClasses).toEqual([CODE]);
    expect(document.querySelector('.class-histogram .score-bars li.you')).not.toBeNull();
  });

  it('a level this device answered before goes to the class alone (class_only)', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted() }, get: { kind: 'ok', body: hist([{ score: S1.optimum.total, count: 3 }]) } };
    const storage = new FakeStorage();
    const p = mount('#/level/w1-01', storage, api, undefined, { classApi: new FakeClasses(), random: seq(0) });
    page = p;
    solve();
    await settle();
    expect(api.postClasses).toEqual([undefined]);
    p.app.destroy();
    api.auto = { post: { kind: 'ok', body: posted({ recorded: false, class_recorded: true, class: classHist }) } };
    await joined(api, storage);
    go('#/level/w1-01');
    for (const k of S1.optimum.answer) if (!document.querySelector(`.play .editor .w[data-i="${k - 1}"].ends`)) clickWord(k - 1);
    control('Set it').click();
    await settle();
    expect(api.postClasses.at(-1)).toEqual({ code: CODE, member: memberHash(DEVICE, CODE), only: true });
    expect(api.posts).toHaveLength(2);
    expect(page?.ctx.classes.first(L1.key)?.state).toBe('recorded');
    // everyone's histogram from that answer counts the device's first answer as "You"
    expect(document.querySelector('.histogram:not(.class-histogram) .score-bars li.you')).not.toBeNull();
    expect(document.querySelector('.class-histogram .score-bars li.you')).not.toBeNull();
  });

  it('not_member: this browser forgets the class and says “You are no longer in this class.”', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted({ class_recorded: false, class_code: 'not_member', class: null }) } };
    const { p, storage } = await joined(api);
    go('#/level/w1-01');
    solve();
    await settle();
    expect(document.querySelector('.class-slot')?.textContent).toContain(CLASS_TEXT.gone);
    // Manager's observation 4: the class's rule is not said under the farewell.
    expect(document.querySelector('.class-slot .only-first')).toBeNull();
    expect(storage.map.has(CLASS_KEY)).toBe(false);
    expect(bar().textContent).toBe(JOIN_TEXT.gone);
    expect(p.ctx.classes.current()).toBeNull();
    // the next level posts no class fields
    go('#/level/w1-02');
    for (const k of solutionOf(levelById('w1-02')!).optimum.answer) clickWord(k - 1);
    control('Set it').click();
    await settle();
    expect(api.postClasses.at(-1)).toBeUndefined();
  });

  it('busy keeps the class answer pending and sends it again on Try again; full and limit refuse it for good; the GET’s not_found forgets the class', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted({ class_recorded: false, class_code: 'busy', class: classHist }) } };
    const { p } = await joined(api);
    go('#/level/w1-01');
    solve();
    await settle();
    expect(document.querySelector('.class-histogram .hist-note')?.textContent).toBe(CLASS_TEXT.busy);
    expect(p.ctx.classes.first(L1.key)?.state).toBe('pending');
    api.auto = { post: { kind: 'ok', body: posted({ recorded: false, class_recorded: false, class_code: 'full', class: classHist }) } };
    control('Try again').click();
    await settle();
    expect(api.postClasses.at(-1)).toEqual({ code: CODE, member: memberHash(DEVICE, CODE), only: true });
    expect(p.ctx.classes.first(L1.key)).toMatchObject({ state: 'refused', code: 'full' });
    // a later reveal: the class read with the GET, which says the class is gone
    api.auto = { get: { kind: 'ok', body: { ...hist([{ score: S1.optimum.total, count: 4 }]), class: null, class_code: 'not_found' } } };
    control('Set it').click();
    await settle();
    expect(api.getClasses.at(-1)).toBe(CODE);
    expect(document.querySelector('.class-slot')?.textContent).toContain(CLASS_TEXT.gone);
    expect(p.ctx.classes.current()).toBeNull();
  });

  it('a class answer not available is said with its own Try again, and a changed level is said', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'unavailable' } };
    await joined(api);
    go('#/level/w1-01');
    solve();
    await settle();
    expect(document.querySelector('.class-slot')?.textContent).toContain(CLASS_TEXT.unavailable);
    expect(control("Try again: load your class's results")).toBeTruthy();
    api.auto = { post: { kind: 'changed' } };
    control("Try again: load your class's results").click();
    await settle();
    expect(document.querySelector('.class-slot')?.textContent).toContain(CLASS_TEXT.changed);
  });

  it('R6.1-1: “Clear it” (signed out) keeps the class and says so, in the confirmation and after; with no class, no class is named', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted({ class_recorded: true, class: classHist }) } };
    const { storage } = await joined(api);
    go('#/level/w1-01');
    solve();
    await settle();
    const before = storage.map.get(CLASS_KEY);
    expect(JSON.parse(before ?? 'null').levels).not.toEqual({});
    go('#/me');
    control('Clear it').click();
    const ask = document.querySelector('.confirm:not([hidden]) p')?.textContent ?? '';
    expect(ask).toBe(`${ME_TEXT.clearWhat} ${classKeptAsk('Period 3')}`);
    control('Yes, clear it').click();
    expect(document.body.textContent).toContain(`${ME_TEXT.cleared} ${classKeptDone('Period 3')}`);
    // What it says holds: the class, with its first settings, and the membership are kept.
    expect(storage.map.get(CLASS_KEY)).toBe(before);
    expect(bar().textContent).toContain('In class Period 3');
    // About says the same (R6.1-1), and what a session ending unseen leaves (R6.1-2).
    expect(STORED.browser).toContain('“Clear it” and “Delete my data” leave it');
    expect(STORED.classNote).toContain('“Clear it” and “Delete my data” on Your progress leave it, and you stay in the class');
    expect(STORED.classNote).toContain('someone else signs in here (then it is forgotten, and this browser gets a new device id)');
    expect(STORED.classNote).toContain('a class joined here while nobody is signed in meanwhile gets a new device id first. While this browser keeps a sign-in the game could not check just then (for example offline), the class link offers no Join until it can.');
    // The nearest case: no class, and the words name none.
    page?.app.destroy();
    page = mount('#/me');
    control('Clear it').click();
    expect(document.querySelector('.confirm:not([hidden]) p')?.textContent).toBe(ME_TEXT.clearWhat);
    control('Yes, clear it').click();
    expect(document.body.textContent).not.toContain('Leave class');
  });

  it('R6.1-1: “Delete my data” (signed in) keeps the class and says so; the class joined in another tab is named when the confirmation opens', async () => {
    const storage = new FakeStorage();
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    const p = mount('#/me', storage, new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), accountControl: () => document.createElement('details'), classApi: new FakeClasses(), random: seq(0) });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(ANN);
    await settle();
    control('Delete my data').click();
    expect(document.querySelector('.confirm:not([hidden]) p')?.textContent).toBe(ME_TEXT.deleteWhat);
    control('Keep it').click();
    // Another tab joins: the note appears in storage, and the confirmation opened now names the class.
    storage.map.set(classKey(ANN.id), JSON.stringify({ code: CODE, name: 'Period 3', adjective: 0, noun: 0, hash: 'e'.repeat(64), levels: { [L1.key]: { answer: [...S1.optimum.answer], moves: 5, state: 'recorded' } } }));
    const note = storage.map.get(classKey(ANN.id));
    control('Delete my data').click();
    expect(document.querySelector('.confirm:not([hidden]) p')?.textContent).toBe(`${ME_TEXT.deleteWhat} ${classKeptAskDelete('Period 3')}`);
    control('Yes, delete my data').click();
    await settle();
    expect(document.body.textContent).toContain(classKeptDone('Period 3'));
    expect(storage.map.get(classKey(ANN.id))).toBe(note);
  });

  it('M6-O2: an instructor in their own class: “Delete my data” deletes it, says so and forgets it; another’s class is kept and said kept', async () => {
    const run = async (own: boolean) => {
      const storage = new FakeStorage();
      const server = new FakeServer();
      const classes = new FakeClasses();
      const holder: { p: Page | null } = { p: null };
      const p = mount(`#/class/${CODE}`, storage, new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), accountControl: () => document.createElement('details'), classApi: classes, random: seq(0) });
      holder.p = p;
      page = p;
      p.ctx.cloud.setPerson(ANN);
      await settle();
      control('Join').click();
      await settle();
      // Ann owns one class; when it is the one she joined, the delete removes it (class_info then says not_found).
      server.ownedClasses = 1;
      server.onDeleteClasses = () => {
        if (own) classes.name = null;
      };
      go('#/me');
      await settle();
      control('Delete my data').click();
      control('Yes, delete my data').click();
      await settle();
      return { storage, classes, text: document.body.textContent ?? '' };
    };
    const mine = await run(true);
    expect(mine.text).toContain(classDeletedDone('Period 3'));
    expect(mine.text).not.toContain(classKeptDone('Period 3'));
    expect(mine.storage.map.has(classKey(ANN.id))).toBe(false);
    expect(bar().textContent).not.toContain('In class');
    page?.app.destroy();
    const theirs = await run(false);
    expect(theirs.text).toContain(classKeptDone('Period 3'));
    expect(theirs.storage.map.has(classKey(ANN.id))).toBe(true);
    expect(theirs.classes.calls.filter((c) => c.startsWith('info')).length).toBe(2);
  });

  /** Ann joins a class, owns `owned` classes, then presses "Delete my data"; `down` loses `class_info` after the delete. */
  async function deleteWithClass(opts: { own: boolean; owned: number; down: boolean }) {
    const storage = new FakeStorage();
    const server = new FakeServer();
    const classes = new FakeClasses();
    const holder: { p: Page | null } = { p: null };
    const p = mount(`#/class/${CODE}`, storage, new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), accountControl: () => document.createElement('details'), classApi: classes, random: seq(0) });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(ANN);
    await settle();
    control('Join').click();
    await settle();
    server.ownedClasses = opts.owned;
    server.onDeleteClasses = () => {
      if (opts.own) classes.name = null;
      if (opts.down) classes.down = true;
    };
    go('#/me');
    await settle();
    const before = classes.calls.length;
    control('Delete my data').click();
    control('Yes, delete my data').click();
    await settle();
    return { storage, infos: classes.calls.slice(before).filter((c) => c.startsWith('info')).length, text: document.querySelector('.me-message')?.textContent ?? '' };
  }

  it('R6.3-2: after a delete that removed classes, a class_info that cannot be reached says what may have happened, not “kept”', async () => {
    const lost = await deleteWithClass({ own: true, owned: 1, down: true });
    expect(lost.infos).toBe(1);
    expect(lost.text).toContain(classUnknownDone('Period 3'));
    expect(lost.text).not.toContain(classKeptDone('Period 3'));
    expect(lost.text).not.toContain(classDeletedDone('Period 3'));
    // Nothing is forgotten on a guess: "Leave class" (whose not_found forgets it) or the next class answer settles it.
    expect(lost.storage.map.has(classKey(ANN.id))).toBe(true);
    page?.app.destroy();
    // The nearest cases the old code got right: reached and gone, reached and there.
    const gone = await deleteWithClass({ own: true, owned: 1, down: false });
    expect(gone.text).toContain(classDeletedDone('Period 3'));
    page?.app.destroy();
    const there = await deleteWithClass({ own: false, owned: 1, down: false });
    expect(there.text).toContain(classKeptDone('Period 3'));
  });

  it('R6.3-2: with no classes deleted, class_info is not asked, and the class is said kept', async () => {
    const r = await deleteWithClass({ own: false, owned: 0, down: true });
    expect(r.infos).toBe(0);
    expect(r.text).toContain(classKeptDone('Period 3'));
    expect(r.text).not.toContain(classUnknownDone('Period 3'));
  });

  it('M3-D2: signed out on the page with a kept session it could not check, #/me says so and offers Try again; with none, it does not', async () => {
    const reload = vi.spyOn(meIo, 'reload').mockImplementation(() => undefined);
    try {
      page = mount('#/me', new FakeStorage(), new FakeApi(), undefined, { storedSignIn: () => ANN.id });
      const note = document.querySelector('.unchecked') as HTMLElement;
      expect(note.textContent).toContain(ME_TEXT.unchecked);
      expect(document.body.textContent).toContain(ME_TEXT.signedOut);
      const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      control('Try again', note).click();
      expect(reload).not.toHaveBeenCalled();
      expect(note.querySelector('.retry-offline')?.textContent).toBe(OFFLINE_RETRY);
      online.mockRestore();
      control('Try again', note).click();
      expect(reload).toHaveBeenCalledTimes(1);
      page.app.destroy();
      page = mount('#/me', new FakeStorage(), new FakeApi(), undefined, { storedSignIn: () => null });
      expect(document.querySelector('.unchecked')).toBeNull();
      expect(document.body.textContent).not.toContain(ME_TEXT.unchecked);
    } finally {
      reload.mockRestore();
    }
  });

  describe('R6.1-2 and R6.2-1: a session that ended unseen, and one that could not be read at this load', () => {
    const NOTE_OF = (hash: string) => JSON.stringify({ code: CODE, name: 'Period 3', adjective: 0, noun: 0, hash, levels: {} });
    function browser() {
      const storage = new FakeStorage();
      let ids = 0;
      const classes = new FakeClasses();
      const server = new FakeServer();
      const pages: Page[] = [];
      const open = (first: typeof ANN | null, hash = `#/class/${CODE}`) => {
        const holder: { p: Page | null } = { p: null };
        const device = localDevice(() => storage as unknown as Storage, () => (++ids).toString(16).padStart(32, '0'));
        // The live build's reader of the session auth-js keeps (src/lib/stored-session.ts), over this browser's storage.
        const kept = storedSignIn(() => storage as unknown as Storage, { url: 'https://auth.hintwise.org', anonKey: 'anon' });
        const p = mount(hash, storage, new FakeApi(), device, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), classApi: classes, random: seq(0.5 / 64, 0.5 / 64), storedSignIn: kept });
        holder.p = p;
        page = p;
        pages.push(p);
        p.ctx.cloud.setPerson(first);
        return p;
      };
      const join = async () => {
        await settle();
        control('Join').click();
        await settle();
      };
      return { storage, classes, open, join, pages };
    }

    it('R6.2-1: a signed-in member whose session cannot be read at a load (nobody first, then the same person) keeps the class and the device id', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      const note = b.storage.map.get(classKey(ANN.id));
      page?.app.destroy();
      // The next load: the refresh fails, so the first state is nobody; later it works, and Ann is back.
      const p2 = b.open(null, '#/');
      const id = p2.ctx.device.id();
      expect(b.storage.map.get(classKey(ANN.id))).toBe(note);
      p2.ctx.cloud.setPerson(ANN);
      expect(b.storage.map.get(classKey(ANN.id))).toBe(note);
      expect(p2.ctx.device.id()).toBe(id);
      expect(bar().textContent).toContain('In class Period 3');
      go(`#/class/${CODE}`);
      await settle();
      expect(document.body.textContent).not.toContain('Join the class');
      expect(b.classes.members.size).toBe(1);
    });

    it('R6.2-1, the second-tab form: a tab that loads with the session unreadable leaves the signed-in tab’s class alone', async () => {
      const b = browser();
      const tab1 = b.open(ANN);
      await b.join();
      const note = b.storage.map.get(classKey(ANN.id));
      // Tab 2, on the same storage, starts at nobody; tab 1 hears the storage event.
      const tab2 = b.open(null, '#/');
      tab1.ctx.classes.changed();
      expect(b.storage.map.get(classKey(ANN.id))).toBe(note);
      expect(tab1.ctx.classes.current()?.code).toBe(CODE);
      expect(tab2.ctx.classes.current()).toBeNull();
      tab2.app.destroy();
    });

    it('R6.1-2: after a real unseen end, Bob signing in removes Ann’s note with a new id, and joins as his own member', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      const annHash = [...b.classes.members.keys()][0];
      page?.app.destroy();
      const p2 = b.open(null);
      p2.ctx.cloud.setPerson(BOB);
      expect(b.storage.map.has(classKey(ANN.id))).toBe(false);
      go(`#/class/${CODE}`);
      await b.join();
      expect(b.classes.members.size).toBe(2);
      expect(memberHash(p2.ctx.device.id(), CODE)).not.toBe(annHash);
      // Another form: Bob as the page's first state.
      page?.app.destroy();
      b.storage.map.set(classKey(ANN.id), NOTE_OF(annHash));
      const before = localDevice(() => b.storage as unknown as Storage, () => 'x'.repeat(32)).id();
      const p3 = b.open(BOB);
      expect(b.storage.map.has(classKey(ANN.id))).toBe(false);
      expect(p3.ctx.device.id()).not.toBe(before);
    });

    /** auth-js's stored session for a person, as it keeps it when a refresh fails for want of a connection. */
    const keepSession = (b: ReturnType<typeof browser>, who: typeof ANN) =>
      b.storage.map.set('sb-auth-auth-token', JSON.stringify({ access_token: 'expired', refresh_token: 'r', expires_at: 1, user: { id: who.id, email: who.email } }));

    it('R6.3-1: a member shown as nobody (their kept session unread) is offered no Join, so no second member; their class is back with the session', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      expect(b.classes.members.size).toBe(1);
      page?.app.destroy();
      // The next load: the refresh fails offline, so the page shows nobody; auth-js keeps Ann's session in storage.
      keepSession(b, ANN);
      const p2 = b.open(null);
      const id = p2.ctx.device.id();
      await settle();
      expect(document.querySelector('.class-join .note.unchecked')?.textContent).toContain(JOIN_TEXT.unchecked);
      expect([...document.querySelectorAll('.class-join button')].map((x) => x.textContent)).toEqual(['Try again']);
      const reload = vi.spyOn(meIo, 'reload').mockImplementation(() => undefined);
      const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      try {
        // Offline, "Try again" stays on the page and says so (R7.1-3); online, it loads the page again.
        control('Try again').click();
        expect(reload).not.toHaveBeenCalled();
        expect(document.querySelector('.class-join .retry-offline')?.textContent).toBe(OFFLINE_RETRY);
        online.mockReturnValue(true);
        control('Try again').click();
        expect(reload).toHaveBeenCalledTimes(1);
      } finally {
        reload.mockRestore();
        online.mockRestore();
      }
      expect(p2.ctx.device.id()).toBe(id);
      expect(b.classes.members.size).toBe(1);
      // The refresh works: Ann's class is shown, with her one member.
      p2.ctx.cloud.setPerson(ANN);
      await settle();
      expect(document.body.textContent).toContain('You are in this class as');
      expect(b.classes.members.size).toBe(1);
    });

    it('R6.3-1 (review): another person at the screen while that session is kept cannot join as its owner’s member; with no kept session the id is renewed', async () => {
      for (const kept of [ANN, BOB] as const) {
        const b = browser();
        b.open(ANN);
        await b.join();
        page?.app.destroy();
        keepSession(b, kept);
        b.open(null);
        await settle();
        expect(document.body.textContent).toContain(JOIN_TEXT.unchecked);
        expect(document.querySelector('.class-join button.primary')).toBeNull();
        expect(b.classes.calls.filter((c) => c.startsWith('join'))).toHaveLength(1);
        page?.app.destroy();
      }
      const b = browser();
      b.open(ANN);
      await b.join();
      page?.app.destroy();
      const p2 = b.open(null);
      const id = p2.ctx.device.id();
      await b.join();
      expect(p2.ctx.device.id()).not.toBe(id);
      expect(b.classes.members.size).toBe(2);
    });

    it('R7.1-4: a kept sign-in that appears after Join was drawn stops the join when it is pressed', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      page?.app.destroy();
      b.open(null);
      await settle();
      expect(document.querySelector('.class-join button.primary')?.textContent).toBe('Join');
      // Another tab stores a session it could not check; this page's person is still nobody, so nothing redraws.
      keepSession(b, ANN);
      control('Join').click();
      await settle();
      expect(b.classes.calls.filter((c) => c.startsWith('join'))).toHaveLength(1);
      expect(b.classes.members.size).toBe(1);
      expect(document.body.textContent).toContain(JOIN_TEXT.unchecked);
      expect(document.querySelector('.class-join button.primary')).toBeNull();
    });

    it('review: "Try again" after a join whose reply was lost joins with the same hash, so the server answers the one member it made', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      page?.app.destroy();
      const p2 = b.open(null);
      b.classes.lostReplies = 1;
      await b.join();
      expect(document.body.textContent).toContain(JOIN_TEXT.unreachable);
      const renewedId = p2.ctx.device.id();
      expect(b.classes.members.size).toBe(2);
      control('Try again').click();
      await settle();
      expect(p2.ctx.device.id()).toBe(renewedId);
      expect(b.classes.members.size).toBe(2);
      const joins = b.classes.calls.filter((c) => c.startsWith('join'));
      expect(joins[1].split(' ')[2]).toBe(joins[2].split(' ')[2]);
      expect(document.body.textContent).toContain('You are in this class as');
    });

    it('R6.2-1: a signed-out visitor after a real unseen end joins with a hash that is not the stale one; the note stays', async () => {
      const b = browser();
      b.open(ANN);
      await b.join();
      const annHash = [...b.classes.members.keys()][0];
      const note = b.storage.map.get(classKey(ANN.id));
      page?.app.destroy();
      const p2 = b.open(null);
      await b.join();
      expect(b.classes.members.size).toBe(2);
      const visitorHash = [...b.classes.members.keys()][1];
      expect(visitorHash).not.toBe(annHash);
      expect(visitorHash).toBe(memberHash(p2.ctx.device.id(), CODE));
      expect(b.storage.map.get(classKey(ANN.id))).toBe(note);
      expect(bar().textContent).toContain('In class Period 3');
    });
  });

  it('R6.1-5: storage that can be read but not written still keeps the first class answer for the page, and sends it for the class', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted({ class_recorded: true, class: classHist }) } };
    const { storage } = await joined(api);
    storage.readOnly = true;
    go('#/level/w1-01');
    solve();
    await settle();
    expect(api.postClasses[0]).toEqual({ code: CODE, member: expect.any(String), only: false });
  });

  it('AC-50: a change of person forgets the class of the person before; nothing of it reaches the next person', async () => {
    const storage = new FakeStorage();
    const server = new FakeServer();
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: posted() } };
    const holder: { p: Page | null } = { p: null };
    const p = mount('#/', storage, api, undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), classApi: new FakeClasses(), random: seq(0) });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(ANN);
    go(`#/class/${CODE}`);
    await settle();
    control('Join').click();
    await settle();
    expect(storage.map.has(classKey(ANN.id))).toBe(true);
    expect(bar().textContent).toContain('In class Period 3');
    p.ctx.cloud.setPerson(null);
    expect(bar().hidden).toBe(true);
    expect([...storage.map.keys()].filter((k) => k.startsWith('line-break:class'))).toEqual([]);
    p.ctx.cloud.setPerson(BOB);
    expect(bar().hidden).toBe(true);
    go('#/level/w1-01');
    solve();
    await settle();
    expect(api.postClasses.at(-1)).toBeUndefined();
    expect(document.querySelector('.class-slot')?.hasAttribute('hidden')).toBe(true);
    // a signed-out visitor's class moves into the person signing in (as progress does)
    p.ctx.cloud.setPerson(null);
    go(`#/class/${CODE}`);
    await settle();
    control('Join').click();
    await settle();
    p.ctx.cloud.setPerson(ANN);
    expect(bar().textContent).toContain('In class Period 3');
    expect(storage.map.has(CLASS_KEY)).toBe(false);
  });
});

/** A fake of the instructor's calls. */
class FakeTeach implements TeachApi {
  classes: ClassRow[] = [];
  results_: ClassResults | 'not_found' = 'not_found';
  fail = new Set<string>();
  hold = false;
  calls: string[] = [];
  private held: (() => void)[] = [];
  private async step(what: string) {
    this.calls.push(what);
    if (this.hold) await new Promise<void>((r) => this.held.push(r));
    if (this.fail.has(what.split(' ')[0])) throw new AccountError(`${what}: could not reach the database`);
  }
  release() {
    const h = this.held;
    this.held = [];
    for (const g of h) g();
  }
  async list() {
    await this.step('list');
    return [...this.classes];
  }
  async create(name: string) {
    await this.step(`create ${name}`);
    if (this.classes.length >= 20) return 'limit' as const;
    const row = { id: `00000000-0000-4000-8000-${String(this.classes.length + 1).padStart(12, '0')}`, code: CODE, name, created_at: '2026-12-29T10:00:00Z' };
    this.classes.push(row);
    return { id: row.id, code: row.code };
  }
  async remove(id: string) {
    await this.step(`remove ${id}`);
    this.classes = this.classes.filter((c) => c.id !== id);
  }
  async results(id: string) {
    await this.step(`results ${id}`);
    return this.results_;
  }
  async removeMember(id: string) {
    await this.step(`removeMember ${id}`);
    if (this.results_ !== 'not_found') this.results_ = { ...this.results_, members: this.results_.members.filter((m) => m.member_id !== id) };
  }
}

describe('AC-68: #/teach', () => {
  const HEADER = '<header class="top-bar"><div id="signin"><button class="hw-signin-google">G</button><button class="hw-signin-magic">E</button></div></header>';
  async function teachPage(hash: string, teach = new FakeTeach(), signed = true) {
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    const p = mount(hash, new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), teach });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(signed ? ANN : null);
    for (let k = 0; k < 30 && !document.querySelector('.teach'); k++) await flush();
    await settle();
    return { p, teach };
  }

  it('signed out: explains the class link and offers the sign-in buttons, which press the top bar’s own', async () => {
    await teachPage('#/teach', new FakeTeach(), false);
    expect(document.querySelector('h1')?.textContent).toBe(TEACH_TEXT.title);
    expect(document.querySelector('main')?.textContent).toContain(TEACH_TEXT.what);
    const header = document.createElement('div');
    header.innerHTML = HEADER;
    document.body.prepend(header);
    const g = vi.fn();
    const e = vi.fn();
    header.querySelector('.hw-signin-google')?.addEventListener('click', g);
    header.querySelector('.hw-signin-magic')?.addEventListener('click', e);
    const mainButtons = all('main .teach-signin button');
    expect(mainButtons.map((b) => b.querySelector('.hw-signin-label')?.textContent)).toEqual(['Sign in with Google', 'Email code']);
    expect(mainButtons.every((b) => !b.classList.contains('hw-signin-icon'))).toBe(true);
    expect(mainButtons[0].querySelector('svg')).not.toBeNull();
    mainButtons[0].click();
    mainButtons[1].click();
    expect([g.mock.calls.length, e.mock.calls.length]).toEqual([1, 1]);
    header.remove();
  });

  it('signed in: “No classes yet.”, then a class name and “Make class link” give the link …/#/class/<code> with “Copy link”', async () => {
    const { teach } = await teachPage('#/teach');
    expect(document.querySelector('h1')?.textContent).toBe('Your classes');
    expect(document.querySelector('.class-list')?.textContent).toBe(TEACH_TEXT.empty);
    const input = document.getElementById('class-name') as HTMLInputElement;
    expect(document.querySelector('label[for="class-name"]')?.textContent).toBe('Class name');
    input.value = '   ';
    control(TEACH_TEXT.make).click();
    document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(TEACH_TEXT.badName);
    input.value = 'Period 3';
    document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(teach.calls).toContain('create Period 3');
    const box = document.querySelector('.link-box') as HTMLInputElement;
    expect(box.value).toBe(`${location.origin}${location.pathname}#/class/${CODE}`);
    expect(box.value).toMatch(/\/#\/class\/abcdefgh$/);
    expect(document.querySelector('.class-item h3')?.textContent).toBe('Period 3');
    expect(document.activeElement?.textContent).toBe('Copy link');
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    control('Copy link').click();
    await settle();
    expect(writeText).toHaveBeenCalledWith(box.value);
    expect(document.querySelector('.link-row [role="status"]')?.textContent).toBe('Copied');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('no'); } }, configurable: true });
    control('Copy link').click();
    await settle();
    expect(document.querySelector('.link-row [role="status"]')?.textContent).toBe(TEACH_TEXT.copyBy);
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });

  it('a 21st class and a failure are said; the list’s failure has “Try again”', async () => {
    const teach = new FakeTeach();
    for (let i = 0; i < 20; i++) teach.classes.push({ id: `id${i}`, code: CODE, name: `c${i}`, created_at: '' });
    await teachPage('#/teach', teach);
    expect(all('.class-item')).toHaveLength(20);
    (document.getElementById('class-name') as HTMLInputElement).value = 'one more';
    document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(TEACH_TEXT.limit);
    teach.fail.add('create');
    document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(TEACH_TEXT.makeFailed);
    page?.app.destroy();
    const failing = new FakeTeach();
    failing.fail.add('list');
    await teachPage('#/teach', failing);
    expect(document.querySelector('.class-list')?.textContent).toContain(TEACH_TEXT.listFailed);
    failing.fail.delete('list');
    control('Try again').click();
    await settle();
    expect(document.querySelector('.class-list')?.textContent).toBe(TEACH_TEXT.empty);
  });

  it('deleting a class takes one confirmation; “Keep it” keeps it; a failure is said', async () => {
    const teach = new FakeTeach();
    teach.classes.push({ id: 'c1', code: CODE, name: 'Period 3', created_at: '' });
    await teachPage('#/teach', teach);
    control('Delete class').click();
    expect(document.querySelector('.class-item .confirm')?.textContent).toContain(`Delete the class Period 3? ${TEACH_TEXT.deleteAsk}`);
    expect(document.activeElement?.textContent).toBe('Yes, delete the class');
    control('Keep it').click();
    expect(document.querySelector('.class-item .confirm')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Delete class');
    control('Delete class').click();
    teach.fail.add('remove');
    control('Yes, delete the class').click();
    await settle();
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(TEACH_TEXT.deleteFailed);
    teach.fail.delete('remove');
    control('Yes, delete the class').click();
    await settle();
    expect(teach.calls).toContain('remove c1');
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe('The class Period 3 is deleted.');
    expect(document.querySelector('.class-list')?.textContent).toBe(TEACH_TEXT.empty);
  });

  it('an answer that comes back after a change of person is dropped (AC-50)', async () => {
    const teach = new FakeTeach();
    teach.classes.push({ id: 'c1', code: CODE, name: 'Ann’s class', created_at: '' });
    teach.hold = true;
    const { p } = await teachPage('#/teach', teach);
    p.ctx.cloud.setPerson(BOB);
    await settle();
    teach.classes = [];
    teach.release();
    await settle();
    teach.release();
    await settle();
    expect(document.querySelector('main')?.textContent).not.toContain('Ann’s class');
  });

  it('loads on its own: “Loading”, then the screen; a failed load says so with “Try again”; a screen left before it loads draws nothing', async () => {
    page = mount('#/');
    const main = document.getElementById('main') as HTMLElement;
    let fail = true;
    const screen = mountLazyTeach(main, page.ctx, undefined, window, () => (fail ? Promise.reject(new Error('offline')) : import('../src/ui/teach')));
    expect(main.textContent).toContain('Loading');
    await settle();
    expect(main.textContent).toContain('This page did not load. Check your connection and try again.');
    fail = false;
    control('Try again').click();
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe(TEACH_TEXT.title);
    screen.sync();
    screen.destroy();
    const gone = mountLazyTeach(main, page.ctx, undefined, window, () => import('../src/ui/teach'));
    gone.destroy();
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('Loading');
  });

  it('the preview build (no instructor’s calls) says the list cannot be reached', async () => {
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    const p = mount('#/teach', new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null) });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(ANN);
    for (let k = 0; k < 30 && !document.querySelector('.teach'); k++) await flush();
    expect(document.querySelector('.class-list')?.textContent).toBe(TEACH_TEXT.listFailed);
  });
});

describe('AC-71: one class’s results', () => {
  const W2 = LEVELS.find((l) => l.id === 'w2-01')!;
  const results = (): ClassResults => ({
    name: 'Period 3',
    members: [
      { member_id: 'm1', adjective: 0, noun: 0, joined_at: '2026-12-29T09:00:00Z', levels: [{ level_key: L1.key, answer: S1.optimum.answer, moves: 5, created_at: 'a' }, { level_key: W2.key, answer: solutionOf(W2).greedyAnswer, moves: 9, created_at: 'b' }], runs: [{ level_key: SET_KEY, answer: RULE_PARAGRAPHS.map((p) => [...p.optimalAnswer]), steps: 705_475, created_at: 'c' }] },
      { member_id: 'm2', adjective: 1, noun: 2, joined_at: '2026-12-29T09:05:00Z', levels: [{ level_key: 'w1-01.00000000', answer: [1, 2, 3], moves: 3, created_at: 'a' }], runs: [] },
    ],
  });
  async function resultsPage(teach = new FakeTeach()) {
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    const p = mount(`#/teach/${CLASS_ID}`, new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), teach });
    holder.p = p;
    page = p;
    p.ctx.cloud.setPerson(ANN);
    for (let k = 0; k < 30 && !document.querySelector('.teach'); k++) await flush();
    await settle();
    return { p, teach };
  }

  it('lists nicknames against levels with each first score from the breaks, Optimal marked, and World 4’s best total', async () => {
    const teach = new FakeTeach();
    teach.results_ = results();
    await resultsPage(teach);
    expect(document.querySelector('h1')?.textContent).toBe('Period 3');
    const heads = all('.class-table thead th').map((t) => t.textContent);
    expect(heads).toEqual(['Nickname', '1-1', '2-1', 'World 4', 'Remove']);
    const rows = all('.class-table tbody tr').map((r) => [...r.children].map((c) => c.textContent));
    expect(rows[0]).toEqual([pairText(0, 0), `${S1.optimum.total} ★ Optimal`, solutionOf(W2).greedyTotal.toLocaleString('en-US'), `${SET_OPTIMUM.toLocaleString('en-US')} in 705,475 steps ★ Optimal`, 'Remove']);
    expect(rows[1]).toEqual([pairText(1, 2), 'This level has changed', 'Not played–', 'Not played–', 'Remove']);
    const box = document.querySelector('.table-box') as HTMLElement;
    expect(box.getAttribute('role')).toBe('region');
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.querySelector('table')).not.toBeNull();
  });

  it('Manager’s observation 1: “Refresh” reads the class again, shows who joined since, keeps the focus and says “Updated.”', async () => {
    const teach = new FakeTeach();
    teach.results_ = { name: 'Period 3', members: [] };
    await resultsPage(teach);
    expect(document.body.textContent).toContain(TEACH_TEXT.nobody);
    teach.results_ = results();
    control('Refresh').click();
    await settle();
    expect(all('.class-table tbody tr')).toHaveLength(2);
    expect(document.activeElement?.textContent).toBe('Refresh');
    expect(document.querySelector('.teach [role="status"]')?.textContent).toBe(TEACH_TEXT.updated);
    expect(teach.calls.filter((c) => c.startsWith('results'))).toHaveLength(2);
    // A failed read says so and keeps the table.
    teach.fail.add('results');
    control('Refresh').click();
    await settle();
    expect(all('.class-table tbody tr')).toHaveLength(2);
    expect(document.body.textContent).toContain(TEACH_TEXT.unreachable);
  });

  it('“Download CSV” gives the same table', async () => {
    const teach = new FakeTeach();
    teach.results_ = results();
    await resultsPage(teach);
    const saved: { name: string; text: string }[] = [];
    vi.spyOn(csvIo, 'download').mockImplementation((name, text) => saved.push({ name, text }));
    control('Download CSV').click();
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('line-break-class.csv');
    const lines = saved[0].text.split('\r\n');
    expect(lines[1]).toBe(`${pairText(0, 0)},2026-12-29 09:00,${S1.optimum.total} (Optimal),${solutionOf(W2).greedyTotal},${SET_OPTIMUM} in 705475 steps (Optimal)`);
    expect(lines[2]).toBe(`${pairText(1, 2)},2026-12-29 09:05,This level has changed,,`);
  });

  it('removes a member after one confirmation; a failure is said', async () => {
    const teach = new FakeTeach();
    teach.results_ = results();
    await resultsPage(teach);
    control(`Remove ${pairText(1, 2)}`).click();
    expect(document.querySelector('.class-table .confirm')?.textContent).toContain(`Remove ${pairText(1, 2)}? ${TEACH_TEXT.removeAsk}`);
    control('Keep').click();
    expect(document.querySelector('.class-table .confirm')).toBeNull();
    control(`Remove ${pairText(1, 2)}`).click();
    teach.fail.add('removeMember');
    control(`Yes, remove ${pairText(1, 2)}`).click();
    await settle();
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(TEACH_TEXT.removeFailed);
    teach.fail.delete('removeMember');
    control(`Yes, remove ${pairText(1, 2)}`).click();
    await settle();
    expect(teach.calls).toContain('removeMember m2');
    expect(all('.class-table tbody tr')).toHaveLength(1);
    expect(document.querySelector('.teach > p[role="status"]')?.textContent).toBe(`${pairText(1, 2)} is removed.`);
  });

  it('“Nobody has joined yet.”, “That class is not here.” and “Could not reach the class. Try again.”', async () => {
    const teach = new FakeTeach();
    teach.results_ = { name: 'Empty', members: [] };
    await resultsPage(teach);
    expect(document.querySelector('main')?.textContent).toContain(TEACH_TEXT.nobody);
    page?.app.destroy();
    await resultsPage(new FakeTeach());
    expect(document.querySelector('h1')?.textContent).toBe(TEACH_TEXT.notHere);
    page?.app.destroy();
    const failing = new FakeTeach();
    failing.fail.add('results');
    await resultsPage(failing);
    expect(document.querySelector('main')?.textContent).toContain(TEACH_TEXT.unreachable);
    failing.fail.delete('results');
    failing.results_ = results();
    control('Try again').click();
    await settle();
    expect(document.querySelector('h1')?.textContent).toBe('Period 3');
  });
});

describe('AC-72 and AC-73: Share and Save picture', () => {
  const facts = (): ShareFacts => ({ what: 'World 1, level 1', link: 'https://line-break.hintwise.org/#/level/w1-01', score: 85, optimum: 85, unit: null, fullness: [[0.5, 1]], histogram: null });

  it('opens the share sheet with the text; a closed sheet does nothing; a failing one falls back to copying', async () => {
    const share = vi.fn(async () => undefined);
    const box = renderShare(facts, { nav: { share, clipboard: undefined as never } });
    document.body.append(box);
    control('Share', box).click();
    await settle();
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining('Line Break, World 1, level 1: 85') });
    expect(box.querySelector('.share-status')?.textContent).toBe(SHARE_TEXT.shared);
    const abort = vi.fn(async () => {
      throw new DOMException('closed', 'AbortError');
    });
    const writeText = vi.fn(async () => undefined);
    const b2 = renderShare(facts, { nav: { share: abort, clipboard: { writeText } as never } });
    control('Share', b2).click();
    await settle();
    expect(writeText).not.toHaveBeenCalled();
    const broken = vi.fn(async () => {
      throw new Error('denied');
    });
    const b3 = renderShare(facts, { nav: { share: broken, clipboard: { writeText } as never } });
    control('Share', b3).click();
    await settle();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(b3.querySelector('.share-status')?.textContent).toBe('Copied');
    box.remove();
  });

  it('without a share sheet copies with “Copied”; without a clipboard shows the text selected', async () => {
    const writeText = vi.fn(async () => undefined);
    const b = renderShare(facts, { nav: { clipboard: { writeText } as never } });
    control('Share', b).click();
    await settle();
    expect(b.querySelector('.share-status')?.textContent).toBe('Copied');
    const b2 = renderShare(facts, { nav: { clipboard: undefined as never } });
    document.body.append(b2);
    control('Share', b2).click();
    await settle();
    const area = b2.querySelector('.share-text') as HTMLTextAreaElement;
    expect(area.value).toContain('Line Break');
    expect(document.activeElement).toBe(area);
    control('Share', b2).click();
    await settle();
    expect(b2.querySelectorAll('.share-text')).toHaveLength(1);
    b2.remove();
  });

  it('“Save picture” draws on a 1200 x 630 canvas and downloads a PNG from a local address', async () => {
    const drawn: string[] = [];
    const ctx2d = { fillStyle: '', font: '', textAlign: 'left', textBaseline: 'alphabetic', fillRect() {}, fillText(t: string) { drawn.push(t); } };
    const canvas = document.createElement('canvas');
    canvas.getContext = (() => ctx2d) as never;
    const urls: string[] = [];
    const clicks: string[] = [];
    const revoked: string[] = [];
    const later: { f: () => void; ms: number }[] = [];
    const b = renderShare(facts, {
      canvas: () => canvas,
      toBlob: async () => new Blob(['png'], { type: 'image/png' }),
      url: { createObjectURL: () => (urls.push('blob:x'), 'blob:x'), revokeObjectURL: (u: string) => void revoked.push(u) },
      later: (f, ms) => void later.push({ f, ms }),
    });
    document.body.append(b);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(`${this.getAttribute('href')} ${this.getAttribute('download')}`);
    });
    control('Save picture', b).click();
    await settle();
    expect([canvas.width, canvas.height]).toEqual([1200, 630]);
    expect(drawn).toContain('Line Break');
    expect(clicks).toEqual(['blob:x line-break-world-1-level-1.png']);
    // R6.1-4: the address is revoked 10 s after the click, not on the next tick.
    expect(revoked).toEqual([]);
    expect(later.map((l) => l.ms)).toEqual([REVOKE_MS]);
    expect(REVOKE_MS).toBe(10_000);
    later[0].f();
    expect(revoked).toEqual(['blob:x']);
    expect(b.querySelector('.share-status')?.textContent).toBe(SHARE_TEXT.saved);
    click.mockRestore();
    // no 2D context, or no file: said
    const none = document.createElement('canvas');
    none.getContext = (() => null) as never;
    const b2 = renderShare(facts, { canvas: () => none });
    control('Save picture', b2).click();
    await settle();
    expect(b2.querySelector('.share-status')?.textContent).toBe(SHARE_TEXT.noPicture);
    const b3 = renderShare(facts, { canvas: () => canvas, toBlob: async () => null });
    control('Save picture', b3).click();
    await settle();
    expect(b3.querySelector('.share-status')?.textContent).toBe(SHARE_TEXT.noPicture);
    b.remove();
  });

  it('the reveal has both, and the text carries Better than N% of players once the histogram is drawn', async () => {
    const api = new FakeApi();
    const scores = [{ score: S1.optimum.total, count: 3 }, { score: S1.greedyTotal, count: 9 }];
    api.auto = { post: { kind: 'ok', body: { optimum: S1.optimum.total, greedy: S1.greedyTotal, bins: binsOf(S1.optimum.total, S1.greedyTotal, scores), scores, count: 12, moves: [], omitted: 0, drawn: 2, recorded: true, score: S1.greedyTotal, betterThan: 0 } } };
    page = mount('#/level/w1-01', new FakeStorage(), api);
    for (const k of S1.greedyAnswer) clickWord(k - 1);
    control('Set it').click();
    await settle();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    control('Share').click();
    await settle();
    const text = (writeText.mock.calls as unknown as string[][])[0]?.[0];
    expect(text).toBe(`Line Break, World 1, level 1: ${S1.greedyTotal}; the best possible is ${S1.optimum.total}. Better than 0% of players. https://line-break.hintwise.org/#/level/w1-01`);
    expect(control('Save picture')).toBeTruthy();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });
});

describe('AC-72 and AC-73 (Manager’s REJECT), R6.1-3 and R6.1-7: the facts shared are the score’s own', () => {
  const scores = [{ score: S1.optimum.total, count: 3 }, { score: S1.greedyTotal, count: 9 }];
  const histOf = (sc: { score: number; count: number }[]): Histogram => ({ optimum: S1.optimum.total, greedy: S1.greedyTotal, bins: binsOf(S1.optimum.total, S1.greedyTotal, sc), scores: sc, count: sc.reduce((n, x) => n + x.count, 0), moves: [], omitted: 0, drawn: sc.length });
  let writeText: ReturnType<typeof vi.fn>;
  let drawn: { text: string; x: number }[];
  beforeEach(() => {
    writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    drawn = [];
    const ctx2d = { fillStyle: '', font: '', textAlign: 'left', textBaseline: 'alphabetic', fillRect() {}, fillText(text: string, x: number) { drawn.push({ text, x }); } };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx2d) as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['png'], { type: 'image/png' }));
    });
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });
  const shared = async () => {
    writeText.mockClear();
    control('Share').click();
    await settle();
    return (writeText.mock.calls as unknown as string[][])[0]?.[0] ?? '';
  };
  const picture = async () => {
    drawn = [];
    control('Save picture').click();
    await settle();
    return drawn;
  };
  const setOnPage = (answer: readonly number[]) => {
    for (const k of answer) clickWord(k - 1);
    control('Set it').click();
  };
  const tryAgainLevel = () => all('.reveal .buttons button').find((b) => b.textContent === 'Try again') as HTMLElement;

  it('the Manager’s walk: set greedy, Try again, set the optimum: Share and Save picture carry the optimum’s place and bin, not the first answer’s', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: { ...histOf(scores), recorded: true, score: S1.greedyTotal, betterThan: 0 } }, get: { kind: 'ok', body: histOf(scores) } };
    page = mount('#/level/w1-01', new FakeStorage(), api);
    setOnPage(S1.greedyAnswer);
    await settle();
    expect(await shared()).toContain(`: ${S1.greedyTotal}; the best possible is ${S1.optimum.total}. Better than 0% of players.`);
    tryAgainLevel().click();
    await settle();
    // The setting comes back as it was: its breaks are taken out, then the optimum's placed.
    for (const k of S1.greedyAnswer) clickWord(k - 1);
    setOnPage(S1.optimum.answer);
    await settle();
    // 85 is better than the 9 greedy answers of 12: 75 %, by AC-16's rule.
    expect(await shared()).toBe(`Line Break, World 1, level 1: ${S1.optimum.total}; the best possible is ${S1.optimum.total}. Optimal! Better than 75% of players. https://line-break.hintwise.org/#/level/w1-01`);
    const d = await picture();
    expect(d.map((x) => x.text)).toContain('Better than 75% of players');
    // "You" stands over the first bin, the optimum's, where "best" is written.
    const you = d.find((x) => x.text === 'You');
    expect(you?.x).toBe(d.find((x) => x.text === 'best')?.x);
  });

  it('a view that is not the histogram (not available after Try again) leaves "Better than" out; so does a histogram of one answer (D-147)', async () => {
    const api = new FakeApi();
    api.auto = { post: { kind: 'ok', body: { ...histOf(scores), recorded: true, score: S1.greedyTotal, betterThan: 0 } }, get: { kind: 'unavailable' } };
    page = mount('#/level/w1-01', new FakeStorage(), api);
    setOnPage(S1.greedyAnswer);
    await settle();
    tryAgainLevel().click();
    await settle();
    // The setting comes back as it was: its breaks are taken out, then the optimum's placed.
    for (const k of S1.greedyAnswer) clickWord(k - 1);
    setOnPage(S1.optimum.answer);
    await settle();
    expect(await shared()).not.toContain('Better than');
    expect((await picture()).map((x) => x.text)).toContain('No histogram yet');
    page.app.destroy();
    // The player's own answer alone: no percentage (R6.1-7's second mutant).
    const one = new FakeApi();
    one.auto = { post: { kind: 'ok', body: { ...histOf([{ score: S1.greedyTotal, count: 1 }]), recorded: true, score: S1.greedyTotal, betterThan: 0 } } };
    page = mount('#/level/w1-01', new FakeStorage(), one);
    setOnPage(S1.greedyAnswer);
    await settle();
    expect(await shared()).not.toContain('Better than');
  });
});

describe('AC-74: the sounds of a level', () => {
  function soundSpy() {
    const played: SoundName[] = [];
    const s = new Sound(() => null, () => null);
    vi.spyOn(s, 'play').mockImplementation((n) => void played.push(n));
    return { s, played };
  }

  it('placing a break, an overfull line, “Set it” and an optimal result each play their sound; removing a break plays none', async () => {
    const { s, played } = soundSpy();
    page = mount('#/level/w1-01', new FakeStorage(), new FakeApi(), undefined, { sound: s });
    clickWord(S1.optimum.answer[0] - 1);
    expect(played).toEqual(['break']);
    clickWord(S1.optimum.answer[0] - 1);
    expect(played).toEqual(['break']);
    // a break that leaves the first line short and the second overfull... a break after the last word of a long run
    clickWord(L1.scoring.words.length - 3);
    expect(played.at(-1)).toBe('overfull');
    clickWord(L1.scoring.words.length - 3);
    for (const k of S1.optimum.answer) clickWord(k - 1);
    played.length = 0;
    control('Set it').click();
    expect(played).toEqual(['set', 'optimal']);
    await settle();
  });

  it('the header’s button: off at first (aria-pressed false), pressed on and remembered, its icon drawn without markup from text', () => {
    const storage = new FakeStorage();
    const s = new Sound(() => storage as unknown as Storage, () => null);
    document.body.innerHTML = '<button id="sound" aria-label="Sound"><span class="sound-icon"></span></button>';
    const button = document.getElementById('sound') as HTMLElement;
    const stop = mountSoundButton(button, s);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.querySelector('svg path')).not.toBeNull();
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(storage.map.get('line-break:sound')).toBe('on');
    expect(button.querySelectorAll('svg path')).toHaveLength(2);
    stop();
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
