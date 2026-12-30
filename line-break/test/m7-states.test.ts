// @vitest-environment jsdom
/**
 * AC-77 in the page (jsdom): each screen of SPEC section 4 with its loading, empty and error states forced by fakes.
 * Each state shows a sentence in plain words and a way on (a button or a link in the screen), and none shows a code,
 * a stack or a blank area. The browser half (every level and the rule world playing with the database and the
 * function unreachable) is e2e/m7-live.spec.ts. Also M3-D2: the sign-in check that does not end (offline, with a kept
 * session) says why and offers "Try again".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { all, control, FakeApi, FakeStorage, flush, go, mount, type Page } from './helpers/page';
import { FakeServer } from './helpers/account';
import { levelById, solutionOf } from '../src/levels';
import { LOADING_SLOW, LOADING_SLOW_MS, mountLazyRules, mountLazyTeach } from '../src/ui/app';
import { ADMIN_FAILED, NOBODY } from '../src/ui/admin';
import { io as meIo, ME_TEXT, OFFLINE_RETRY } from '../src/ui/me';
import { TEXT as HIST_TEXT } from '../src/ui/histogram';
import { CLASS_TEXT as JOIN_TEXT } from '../src/ui/class';
import { TEACH_TEXT } from '../src/ui/teach';
import type { ClassApi, ClassCall } from '../src/lib/class-api';
import type { ApiResult, PostAnswer } from '../src/lib/answers-api';
import type { ClassResults, ClassRow, TeachApi } from '../src/lib/teach-api';
import { AccountError } from '../src/lib/account-api';

const ANN = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com', name: 'Ann' };
const CODE = 'abcdefgh';
let page: Page | null = null;
afterEach(() => {
  page?.app.destroy();
  page = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) await flush();
};

/**
 * AC-77's three things, of the screen in `main`: a sentence (words ending in a full stop), a way on (a button or a link
 * a person can press), and nothing of a code or a stack.
 */
function honest(label: string, sentence?: string) {
  const main = document.querySelector('main') as HTMLElement;
  const text = (main.textContent ?? '').replace(/\s+/g, ' ').trim();
  expect(text.length, label).toBeGreaterThan(0);
  expect(text, label).toMatch(/[A-Za-z][^.!?]{3,}[.!?]/);
  if (sentence) expect(text, label).toContain(sentence);
  const ways = all('main button, main a[href]').filter((e) => !e.hidden && !e.closest('[hidden]'));
  expect(ways.length, `${label}: a way on`).toBeGreaterThan(0);
  // No status code, error code, stack or programming value.
  expect(text, label).not.toMatch(/\b(undefined|null|NaN|\[object|TypeError|Error:|at \w+ \(|stack|PGRST|JWT|bad_input|not_found|not_member|unavailable|refused)\b|\b(status|error|code) [45]0\d\b/i);
}

const L1 = levelById('w1-01')!;
const OPT = solutionOf(L1).optimum.answer;

class Classes implements ClassApi {
  state: 'ok' | 'gone' | 'down' | 'full' = 'ok';
  async info(): Promise<ClassCall<{ name: string }>> {
    return this.state === 'down' ? { kind: 'unavailable' } : this.state === 'gone' ? { kind: 'error', code: 'not_found' } : { kind: 'ok', value: { name: 'Period 3' } };
  }
  async join(): Promise<ClassCall<{ adjective: number; noun: number }>> {
    return this.state === 'full' ? { kind: 'error', code: 'full' } : this.state === 'down' ? { kind: 'unavailable' } : { kind: 'ok', value: { adjective: 0, noun: 0 } };
  }
  async leave(): Promise<ClassCall<Record<string, never>>> {
    return { kind: 'ok', value: {} };
  }
}

class Teach implements TeachApi {
  classes: ClassRow[] = [];
  results_: ClassResults | 'not_found' = 'not_found';
  failing = false;
  private check() {
    if (this.failing) return Promise.reject(new AccountError('could not reach the database'));
    return Promise.resolve();
  }
  async list() {
    await this.check();
    return [...this.classes];
  }
  async create() {
    await this.check();
    return { id: 'x', code: CODE };
  }
  async remove() {
    await this.check();
  }
  async results() {
    await this.check();
    return this.results_;
  }
  async removeMember() {
    await this.check();
  }
}

describe('M3-D2 and AC-77: the sign-in check that does not end', () => {
  function unknownPage(hash: string) {
    const server = new FakeServer();
    const p = mount(hash, new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => null) });
    page = p;
    return p;
  }

  it('says "Loading", then after a while why, with "Try again"; the screen draws as soon as the state is known', () => {
    vi.useFakeTimers();
    const reload = vi.spyOn(meIo, 'reload').mockImplementation(() => undefined);
    const p = unknownPage('#/me');
    expect(document.querySelector('main h1')?.textContent).toBe('Loading');
    expect(document.querySelector('.loading-slow')).toBeNull();
    vi.advanceTimersByTime(LOADING_SLOW_MS - 1);
    expect(document.querySelector('.loading-slow')).toBeNull();
    vi.advanceTimersByTime(1);
    honest('loading, slow', LOADING_SLOW);
    control('Try again').click();
    expect(reload).toHaveBeenCalledTimes(1);
    // The state arrives (nobody): the screen is drawn and the note goes with the loading screen.
    p.ctx.cloud.setPerson(null);
    expect(document.querySelector('.loading-slow')).toBeNull();
    expect(document.querySelector('main h1')?.textContent).toBe('Your progress');
  });

  it('says why at once when the browser is offline, on a level route too; a change of route keeps one note', () => {
    vi.useFakeTimers();
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    unknownPage('#/level/w1-01');
    honest('loading, offline', LOADING_SLOW);
    go('#/about');
    expect(all('.loading-slow')).toHaveLength(1);
    online.mockReturnValue(true);
    go('#/level/w1-02');
    // Online again: back to the delay.
    expect(document.querySelector('.loading-slow')).toBeNull();
    vi.advanceTimersByTime(LOADING_SLOW_MS);
    expect(all('.loading-slow')).toHaveLength(1);
  });

  it('R7.1-3: "Try again" pressed offline stays on the page, says so, and loads the page again once back online', () => {
    vi.useFakeTimers();
    const reload = vi.spyOn(meIo, 'reload').mockImplementation(() => undefined);
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const p = unknownPage('#/me');
    control('Try again').click();
    control('Try again').click();
    expect(reload).not.toHaveBeenCalled();
    expect(all('.loading-slow .retry-offline').map((e) => e.textContent)).toEqual([OFFLINE_RETRY]);
    honest('loading, offline, pressed', OFFLINE_RETRY);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(reload).toHaveBeenCalledTimes(1);
    // Pressed offline, then the screen drew (the state came): back online, the page is not loaded again.
    online.mockReturnValue(false);
    p.app.destroy();
    const q = unknownPage('#/me');
    control('Try again').click();
    q.ctx.cloud.setPerson(null);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(reload).toHaveBeenCalledTimes(1);
    // Online, it loads the page again at once.
    q.app.destroy();
    unknownPage('#/me');
    vi.advanceTimersByTime(LOADING_SLOW_MS);
    control('Try again').click();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('known before the delay: no note, and no timer left behind', () => {
    vi.useFakeTimers();
    const p = unknownPage('#/');
    p.ctx.cloud.setPerson(null);
    vi.advanceTimersByTime(LOADING_SLOW_MS * 2);
    expect(document.querySelector('.loading-slow')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('AC-77: every screen of section 4, its empty, loading and error states', () => {
  it('Home: empty (nothing solved) and stored progress that cannot be read', () => {
    page = mount('#/');
    honest('home, empty');
    expect(control('Play level 1')).toBeTruthy();
    page.app.destroy();
    const blocked = new FakeStorage();
    blocked.map.set('line-break:progress', '{not json');
    page = mount('#/', blocked);
    honest('home, unreadable', 'Your saved progress could not be read, so the game starts afresh.');
  });

  it('A level: the unset paragraph with the instruction (empty); an unknown level is "That page is not here"', () => {
    page = mount('#/level/w1-01');
    honest('level, unset');
    expect(document.querySelector('.howto')?.textContent).toMatch(/tap the word/i);
    go('#/level/w9-99');
    honest('level, not here', 'That page is not here');
    expect(control('Back to the levels')).toBeTruthy();
  });

  it('The reveal and histogram: loading, unavailable (with Try again) and a changed level', async () => {
    const results: [string, ApiResult<PostAnswer> | null, string][] = [
      ['loading', null, HIST_TEXT.loading],
      ['unavailable', { kind: 'unavailable' }, HIST_TEXT.unavailable],
      ['changed', { kind: 'changed' }, HIST_TEXT.changed],
    ];
    for (const [label, r, words] of results) {
      page?.app.destroy();
      const api = new FakeApi();
      api.auto = null;
      page = mount('#/level/w1-01', new FakeStorage(), api);
      for (const k of OPT) (document.querySelector(`.play .editor .w[data-i="${k - 1}"]`) as HTMLElement).click();
      control('Set it').click();
      if (r) page.api.answer(r);
      await settle();
      honest(`reveal, ${label}`, words);
      expect(control('Next level')).toBeTruthy();
    }
  });

  it('World 4 (#/rules): its part of the game not loading says so with Try again', async () => {
    page = mount('#/');
    const main = document.getElementById('main') as HTMLElement;
    const s = mountLazyRules(main, page.ctx, window, () => Promise.reject(new Error('chunk 404')));
    await settle();
    honest('rules, not loaded', 'World 4 did not load. Check your connection and try again.');
    s.destroy();
  });

  it('#/teach: its part of the game not loading; signed out (empty); the list failing; no classes yet', async () => {
    page = mount('#/');
    const main = document.getElementById('main') as HTMLElement;
    const s = mountLazyTeach(main, page.ctx, undefined, window, () => Promise.reject(new Error('chunk 404')));
    await settle();
    honest('teach, not loaded', 'This page did not load. Check your connection and try again.');
    s.destroy();
    page.app.destroy();
    const teach = new Teach();
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    const open = async (signed: boolean) => {
      page?.app.destroy();
      const p = mount('#/teach', new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), teach });
      holder.p = p;
      page = p;
      p.ctx.cloud.setPerson(signed ? ANN : null);
      for (let k = 0; k < 30 && !document.querySelector('.teach'); k++) await flush();
      await settle();
    };
    await open(false);
    honest('teach, signed out', TEACH_TEXT.what);
    teach.failing = true;
    await open(true);
    honest('teach, list failed', TEACH_TEXT.listFailed);
    teach.failing = false;
    await open(true);
    honest('teach, no classes', 'No classes yet.');
    go('#/teach/00000000-0000-4000-8000-000000000001');
    for (let k = 0; k < 30 && !document.querySelector('.teach'); k++) await flush();
    await settle();
    honest('teach, class not here', 'That class is not here.');
  });

  it('#/class/<code>: not here, unreachable (with Try again) and full', async () => {
    for (const [state, words] of [['gone', JOIN_TEXT.notHere], ['down', JOIN_TEXT.unreachable]] as const) {
      page?.app.destroy();
      const classes = new Classes();
      classes.state = state;
      page = mount(`#/class/${CODE}`, new FakeStorage(), new FakeApi(), undefined, { classApi: classes });
      await settle();
      honest(`class, ${state}`, words);
    }
    page?.app.destroy();
    const classes = new Classes();
    page = mount(`#/class/${CODE}`, new FakeStorage(), new FakeApi(), undefined, { classApi: classes });
    await settle();
    classes.state = 'full';
    control('Join').click();
    await settle();
    honest('class, full', JOIN_TEXT.full);
  });

  it('#/me: nothing solved (signed out); a delete and a download that fail; a sign-in that could not be checked', async () => {
    page = mount('#/me');
    honest('me, nothing solved', ME_TEXT.nothing);
    page.app.destroy();
    page = mount('#/me', new FakeStorage(), new FakeApi(), undefined, { storedSignIn: () => ANN.id });
    honest('me, unchecked', ME_TEXT.unchecked);
    page.app.destroy();
    const server = new FakeServer();
    const holder: { p: Page | null } = { p: null };
    page = mount('#/me', new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null), accountControl: () => document.createElement('details') });
    holder.p = page;
    page.ctx.cloud.setPerson(ANN);
    await settle();
    server.fail.add('export');
    control('Download my data').click();
    await settle();
    honest('me, download failed', ME_TEXT.downloadFailed);
    server.fail.add('delete');
    control('Delete my data').click();
    control('Yes, delete my data').click();
    await settle();
    honest('me, delete failed', ME_TEXT.deleteFailed);
  });

  it('#/admin: loading, the error with Try again, and nobody signed in yet', async () => {
    const server = new FakeServer();
    server.admins.add(ANN.id);
    const holder: { p: Page | null } = { p: null };
    const open = async () => {
      page?.app.destroy();
      page = mount('#/admin', new FakeStorage(), new FakeApi(), undefined, { account: server.as(() => holder.p?.ctx.cloud.person()?.id ?? null) });
      holder.p = page;
      page.ctx.cloud.setPerson(ANN);
      await settle();
    };
    server.hold.add('adminUsers');
    await open();
    expect(document.querySelector('main h1')?.textContent).toBe('Loading');
    server.release();
    server.hold.clear();
    server.fail.add('adminUsers');
    await open();
    honest('admin, error', ADMIN_FAILED);
    expect(control('Try again')).toBeTruthy();
    server.fail.clear();
    await open();
    honest('admin, nobody', NOBODY);
  });

  it('About and the not-found screen', () => {
    page = mount('#/about');
    honest('about');
    go('#/nowhere');
    honest('not found', 'That page is not here');
  });
});
