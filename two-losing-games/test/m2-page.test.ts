// @vitest-environment jsdom
/**
 * Milestone 2 on the page, in jsdom: the routes (AC-16), the list of patterns tried (AC-20, S2-8), keeping it on the
 * device (AC-21), the goals (AC-23), AC-11 and AC-12 with the kept list, About (AC-41, S2-6), and the "Why does that
 * work?" button (AC-53, AC-54). What is in view after a press is measured in e2e/m2.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { allStrategyForms } from '../src/core/strategy';
import { LIST_KEY } from '../src/lib/device-list';
import { mountApp, type App, type AppOptions } from '../src/ui/app';

const html = readFileSync('index.html', 'utf8');
const SECRET = /multiple of 3|(?<![\d.])9\.5%|74\.5%|0\.095|0\.745|mod 3|remainder|divided by 3/i;
let app: App;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), ...opts });
  return app;
};
const entries = () => $$('.tried-list li').map((li) => li.dataset.form);
const stored = () => JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as string[] | null;

/** Visible text and accessible names under `root`, hidden subtrees left out. */
function readable(root: Element): string {
  const out: string[] = [];
  const walk = (n: Element) => {
    if ((n as HTMLElement).hidden || n.getAttribute('aria-hidden') === 'true') return;
    for (const a of ['aria-label', 'title', 'alt']) if (n.getAttribute(a)) out.push(n.getAttribute(a)!);
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out.push(c.textContent ?? '');
      else if (c.nodeType === 1) walk(c as Element);
    }
  };
  walk(root);
  return out.join(' ');
}

beforeEach(() => {
  // jsdom has no scrolling; the page's scroll to the top on a change of screen is checked in e2e/m2.spec.ts.
  window.scrollTo = () => undefined;
  localStorage.clear();
  history.replaceState(null, '', '/');
  mount();
});

describe('AC-16 a pattern from its address', () => {
  it('#/p/abb runs ABB with seed 1, puts it in the box and writes the address in capitals', async () => {
    await app.route('#/p/abb');
    expect($<HTMLInputElement>('#pattern').value).toBe('ABB');
    expect($('.result-pattern').textContent).toBe('ABB');
    expect([...app.results.keys()]).toEqual(['ABB/1']);
    expect(location.hash).toBe('#/p/ABB');
  });

  it('#/p/<pattern>/<seed> runs with that seed and keeps it in the address', async () => {
    await app.route('#/p/AAB/42');
    expect([...app.results.keys()]).toEqual(['AAB/42']);
    expect(location.hash).toBe('#/p/AAB/42');
    expect(app.results.get('AAB/42')!.run.seed).toBe(42);
  });

  it('a link with another letter, over 20 letters or a bad seed shows home with the message, and runs nothing', async () => {
    for (const h of ['#/p/ABC', `#/p/${'A'.repeat(21)}`, '#/p/ABB/0', '#/p/ABB/1000000', '#/p/ABB/2.5']) {
      await app.route(h);
      expect($('.link-message').textContent, h).toBe("That link's pattern is not valid.");
      expect($('.link-message').getAttribute('role')).toBe('alert');
      expect($('.home').hidden).toBe(false);
    }
    expect(app.results.size).toBe(0);
    // The next run clears it.
    byName('Play game A').click();
    await settle();
    expect($('.link-message').textContent).toBe('');
  });

  it('the address follows each run, however it was run, and an unknown route is the home screen', async () => {
    byName('Play game A').click();
    await settle();
    expect(location.hash).toBe('#/p/A');
    $<HTMLInputElement>('#pattern').value = 'b a b';
    $<HTMLFormElement>('form').requestSubmit();
    await settle();
    expect(location.hash).toBe('#/p/BAB');
    byName('Run ABB').click(); // the list's entry for BAB's form
    await settle();
    expect(location.hash).toBe('#/p/ABB');
    await app.route('#/somewhere');
    expect($('.home').hidden).toBe(false);
    expect($('.about').hidden).toBe(true);
    const before = history.length;
    await app.run('AAB');
    expect(history.length).toBe(before);
  });
});

describe('AC-20 "Patterns you tried"', () => {
  it('before any run it says "Nothing yet. Play game A to start."', () => {
    expect($('.tried h2').textContent).toBe('Patterns you tried');
    expect($('.tried .empty').textContent).toBe('Nothing yet. Play game A to start.');
  });

  it('ABB then BAB: one entry, ABB, and the second run says "Same strategy as ABB"', async () => {
    await app.run('ABB');
    expect($('.result-same')).toBeNull();
    await app.run('BAB');
    expect(entries()).toEqual(['ABB']);
    expect($('.result').textContent).toContain('Same strategy as ABB');
    expect($('.result-pattern').textContent).toBe('BAB');
  });

  it('BAB run first is listed as ABB and says so', async () => {
    await app.run('BAB');
    expect(entries()).toEqual(['ABB']);
    expect($('.result-same').textContent).toBe('Same strategy as ABB');
  });

  it('is sorted by exact drift, highest first, and shows drift and verdict', async () => {
    for (const p of ['A', 'ABB', 'B', 'AAB', 'ABABB']) await app.run(p);
    expect(entries()).toEqual(['ABABB', 'ABB', 'AAB', 'B', 'A']);
    const abb = $('.tried-list li[data-form="ABB"]');
    expect(abb.querySelector('.tried-drift')!.textContent).toBe('+57.4');
    expect(abb.querySelector('.tried-verdict')!.textContent).toBe('Climbs');
    expect($('.tried-list li[data-form="A"] .tried-verdict').textContent).toBe('Sinks');
  });

  it('an entry runs when it is pressed, and its button keeps the focus', async () => {
    await app.run('AAB');
    await app.run('A');
    const entry = byName('Run AAB');
    expect(entry.textContent).toBe('AAB');
    entry.focus();
    entry.click();
    await settle();
    expect($('.result-pattern').textContent).toBe('AAB');
    expect($<HTMLInputElement>('#pattern').value).toBe('AAB');
    expect(document.activeElement).toBe(byName('Run AAB'));
  });

  it('"Remove" takes an entry from the list and from the device; the focus goes to the heading with a status line (S2-8)', async () => {
    await app.run('ABB');
    await app.run('A');
    expect(stored()).toEqual(['ABB', 'A']);
    const remove = byName('Remove ABB');
    expect(remove.textContent).toBe('Remove');
    remove.focus();
    remove.click();
    expect(entries()).toEqual(['A']);
    expect(stored()).toEqual(['A']);
    expect(document.activeElement).toBe($('#list-heading'));
    expect($('.list-status').textContent).toBe('Removed ABB. One goal is open again.');
    expect($('.list-status').getAttribute('role')).toBe('status');
    // A second Enter lands on the heading, which does nothing: one entry, not a run of them.
    (document.activeElement as HTMLElement).click();
    expect(entries()).toEqual(['A']);
    byName('Remove A').click();
    expect($('.list-status').textContent).toBe('Removed A.');
    expect($('.tried .empty').textContent).toBe('Nothing yet. Play game A to start.');
    expect(localStorage.getItem(LIST_KEY)).toBeNull();
  });

  it('holds at most 500: a new one is refused with the full-list message, solves nothing, and a known one still runs', async () => {
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
    localStorage.setItem(LIST_KEY, JSON.stringify(forms));
    mount();
    expect(entries()).toHaveLength(500);
    const goalsBefore = $$('.goal-state').map((g) => g.textContent);
    await app.run('ABB');
    expect($('.result-full').textContent).toBe('Your list is full. Remove some to save more.');
    expect(entries()).not.toContain('ABB');
    expect($$('.goal-state').map((g) => g.textContent)).toEqual(goalsBefore);
    expect($('.goal-status').textContent).toBe('');
    expect(stored()).toHaveLength(500);
    await app.run(forms[3]);
    expect($('.result-full')).toBeNull();
    byName(`Remove ${forms[0]}`).click();
    await app.run('ABB');
    expect($('.result-full')).toBeNull();
    expect(entries()).toContain('ABB');
  });
});

describe('AC-21 kept on the device', () => {
  it('after a reload the list and the goals are as before', async () => {
    for (const p of ['A', 'B', 'ABB', 'AAB']) await app.run(p);
    const goalsBefore = $$('.goal-state').map((g) => g.textContent);
    expect(localStorage.getItem(LIST_KEY)).toBe('["A","B","ABB","AAB"]');
    mount();
    expect(entries()).toEqual(['ABB', 'AAB', 'B', 'A']);
    expect($$('.goal-state').map((g) => g.textContent)).toEqual(goalsBefore);
    // Nothing is announced on load.
    expect($('.goal-status').textContent).toBe('');
    expect($('.goal-count').textContent).toBe('2 of 6 solved');
    expect($('.not-kept').hidden).toBe(true);
  });

  it('with localStorage throwing, the list lives in page memory, the game works and one line says so', async () => {
    mount({
      storage: () => {
        throw new Error('SecurityError');
      },
    });
    expect($('.not-kept').hidden).toBe(false);
    expect($('.not-kept').textContent).toBe('This browser is not keeping your list; it goes when you close the page.');
    await app.run('ABB');
    expect($('.verdict').textContent).toBe('Climbs');
    expect(entries()).toEqual(['ABB']);
    expect($('.goal-count').textContent).toBe('1 of 6 solved');
  });
});

describe('AC-23 the goals panel', () => {
  it('lists the six goals, unsolved, each with a "Hint" that shows its sentence whole', () => {
    expect($('.goals h2').textContent).toBe('Goals');
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect($$('.goal .goal-words strong').map((s) => s.textContent)).toEqual([
      'Make your chips climb',
      'Use more A than B, and still climb',
      'Order matters: three A and three B in six letters, +20 or better',
      "Never two B's in a row, +20 or better",
      'Beat ABB',
      'The best there is: +65.2',
    ]);
    const hint = byName('Hint: Make your chips climb');
    expect(hint.textContent).toBe('Hint');
    const sentence = $('#hint-G1');
    expect(sentence.hidden).toBe(true);
    hint.click();
    expect(sentence.hidden).toBe(false);
    expect(hint.getAttribute('aria-expanded')).toBe('true');
    expect(sentence.textContent).toBe('Use both games: two turns of one for each turn of the other is a good start.');
    for (const p of $$('.hint')) expect(p.textContent).not.toMatch(/\b[AB]{2,20}\b/);
    hint.click();
    expect(sentence.hidden).toBe(true);
  });

  it('a pattern that meets a goal marks it solved with that pattern, raises the count and names it; removing it unsolves it', async () => {
    await app.run('A');
    expect($('.goal-status').textContent).toBe('');
    await app.run('ABB');
    const g1 = $('.goal[data-goal="G1"]');
    expect(g1.classList.contains('solved')).toBe(true);
    expect(g1.querySelector('.goal-state')!.textContent).toBe('Solved with ABB.');
    expect(g1.querySelector<HTMLElement>('.hint-button')!.hidden).toBe(true);
    expect($('.goal-count').textContent).toBe('1 of 6 solved');
    expect($('.goal-status').textContent).toBe('Goal solved: Make your chips climb.');
    expect($('.goal-status').getAttribute('role')).toBe('status');
    await app.run('ABABB');
    expect($('.goal-count').textContent).toBe('3 of 6 solved');
    expect($('.goal-status').textContent).toBe('Goal solved: Beat ABB; The best there is: +65.2.');
    // G1 stays solved with ABB, the first form that met it.
    expect(g1.querySelector('.goal-state')!.textContent).toBe('Solved with ABB.');
    byName('Remove ABB').click();
    expect(g1.querySelector('.goal-state')!.textContent).toBe('Solved with ABABB.');
    byName('Remove ABABB').click();
    expect(g1.classList.contains('solved')).toBe(false);
    expect(g1.querySelector('.goal-state')!.textContent).toBe('Not solved yet.');
    expect(g1.querySelector<HTMLElement>('.hint-button')!.hidden).toBe(false);
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
  });

  it('a typed repeat is judged on its form: AABBABAABBAB solves G3 with AABBAB', async () => {
    await app.run('AABBABAABBAB');
    expect($('.goal[data-goal="G3"] .goal-state').textContent).toBe('Solved with AABBAB.');
  });

  it('a goal solved while its open hint has the focus closes the hint and gives the focus to the heading', async () => {
    const hint = byName('Hint: Make your chips climb');
    hint.click();
    hint.focus();
    await app.run('ABB');
    expect($('#hint-G1').hidden).toBe(true);
    expect(document.activeElement).toBe($('#goals-heading'));
  });
});

describe('AC-11 and AC-12 with the kept list', () => {
  it('a kept list with A and B and no mix shows the nudge on load; one with a mix does not', () => {
    localStorage.setItem(LIST_KEY, '["A","B"]');
    mount();
    expect($('.nudge').hidden).toBe(false);
    localStorage.setItem(LIST_KEY, '["A","B","AB"]');
    mount();
    expect($('.nudge').hidden).toBe(true);
  });

  it('a kept list that holds a climber opens the reveal on load, about the best climber', () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB","A"]');
    mount();
    expect($('.reveal').hidden).toBe(false);
    expect($('.share').textContent).toContain('30.7% of its turns with ABB,');
  });

  it('a kept list without a climber keeps B\'s secret, on home and on About (S2-6)', async () => {
    localStorage.setItem(LIST_KEY, '["A","B","AB","AAABBB"]');
    mount();
    expect(document.querySelector('.reveal')).toBeNull();
    expect(readable(document.body)).not.toMatch(SECRET);
    await app.route('#/about');
    expect(readable($('.about'))).not.toMatch(SECRET);
  });
});

describe('AC-41 About', () => {
  it('opens on #/about in place of the game, with the focus on its heading, and goes back to the game', async () => {
    await app.run('ABB');
    await app.route('#/about');
    expect($('.about').hidden).toBe(false);
    expect($('.home').hidden).toBe(true);
    expect(document.activeElement).toBe($('#about-heading'));
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(($('.links a') as HTMLAnchorElement).getAttribute('href')).toBe('#/about');
    await app.route('#/');
    expect($('.home').hidden).toBe(false);
    expect($('.about').hidden).toBe(true);
    // The game is as it was.
    expect($('.result-pattern').textContent).toBe('ABB');
    expect(app.results.size).toBe(1);
  });

  it('says each M2 privacy row, the first services sentence and what is exact and what is simulated, and nothing of accounts', () => {
    const text = readable($('.about').cloneNode(true) as Element).replace(/\s+/g, ' ');
    const about = $('.about').textContent!.replace(/\s+/g, ' ');
    expect(text).toBe(''); // hidden until opened
    for (const words of [
      'The patterns you tried.',
      'kept in this browser only, until you remove them with "Remove" in the list or clear the browser\'s data',
      'Anyone who uses this browser can see them.',
      'Your light or dark choice.',
      'kept in this browser until you clear the browser\'s data, and only this browser uses it',
      'Visit counts.',
      'the name of a site you leave for by a link (its name only)',
      'Never a pattern, a name or an email.',
      'HintWise\'s database (Supabase, US East) with no set end date',
      'the code that marks a visitor changes every day',
      'Only HintWise sees them.',
      'None of this can be downloaded from the app.',
      "Netlify serves this page, Cloudflare handles its address, and visits are counted without cookies in HintWise's database at Supabase.",
      'The drift beside every run is exact: it is worked out from the games\' rules, not from a simulation',
      'The average and the chart are a simulation: 1,000 players each play 1,000 turns',
    ])
      expect(about, words).toContain(words);
    expect(about).not.toMatch(/sign in|signed in|account|email address|Resend|Google/i);
    expect(about).not.toMatch(SECRET);
    const link = $('.about a[href^="https://"]') as HTMLAnchorElement;
    expect(link.href).toBe('https://en.wikipedia.org/wiki/Parrondo%27s_paradox');
    expect(link.textContent).toBe("Parrondo's paradox");
    expect(document.head.querySelector('link[rel="prefetch"], link[rel="preconnect"]')).toBeNull();
  });
});

describe('AC-53 and AC-54 "Why does that work?"', () => {
  it('every Climbs result has the button under the verdict, inside the status region; other results have none', async () => {
    await app.run('A');
    expect($('.why-button')).toBeNull();
    await app.run('ABB');
    const why = $('.why-button');
    expect(why.textContent).toBe('Why does that work?');
    expect(why.closest('[role="status"]')).toBe($('.result'));
    expect($('.result').textContent).toContain('Why does that work?');
    expect($('.result-head').nextElementSibling).toBe(why.parentElement);
    await app.run('AABBB'); // Climbs at +1.0
    expect($('.why-button')).not.toBeNull();
    await app.run('AAABBB'); // Barely moves
    expect($('.why-button')).toBeNull();
    byName('Run ABB').click(); // from the list
    await settle();
    expect($('.why-button')).not.toBeNull();
    await app.route('#/p/ABABB/9'); // from an address
    expect($('.why-button')).not.toBeNull();
  });

  it('a press moves to the section\'s heading and focuses it; the address and the result stay and nothing runs', async () => {
    await app.run('ABB');
    const heading = $('#why-heading');
    let scrolled: ScrollIntoViewOptions | undefined;
    heading.scrollIntoView = (o?: boolean | ScrollIntoViewOptions) => void (scrolled = o as ScrollIntoViewOptions);
    const hash = location.hash;
    const resultHtml = $('.result').innerHTML;
    const runs = app.results.size;
    $('.why-button').click();
    await settle();
    expect(document.activeElement).toBe(heading);
    expect(heading.tabIndex).toBe(-1);
    expect(scrolled).toEqual({ block: 'start' });
    expect(location.hash).toBe(hash);
    expect($('.result').innerHTML).toBe(resultHtml);
    expect(app.results.size).toBe(runs);
  });
});

describe('R2.1-1 a removed pattern stays removed', () => {
  /** A reload: the page mounted again on the same storage, then routed to the address it has. */
  const reload = async () => {
    mount();
    await app.route(location.hash);
  };

  it('Remove of the pattern on the address takes the pattern out of the address, so a reload does not run it again', async () => {
    for (const p of ['A', 'B', 'ABB']) await app.run(p);
    expect(location.hash).toBe('#/p/ABB');
    byName('Remove ABB').click();
    expect(location.hash).toBe('');
    expect(location.pathname).toBe('/');
    await reload();
    expect(stored()).toEqual(['A', 'B']);
    expect(entries()).toEqual(['B', 'A']);
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect(app.results.size).toBe(0);
  });

  it('another form of the same strategy on the address (a rotation, a seed) is taken out too', async () => {
    await app.run('BAB');
    expect(location.hash).toBe('#/p/BAB');
    byName('Remove ABB').click();
    expect(location.hash).toBe('');
    // A typed address is a new history entry, with no state of its own.
    history.pushState(null, '', '#/p/abbabb/7');
    await app.route('#/p/abbabb/7');
    expect(location.hash).toBe('#/p/ABBABB/7');
    byName('Remove ABB').click();
    expect(location.hash).toBe('');
    await reload();
    expect(stored()).toBeNull();
  });

  it('the nearest case: Remove of another pattern leaves the address, and a reload runs only that one', async () => {
    await app.run('ABB');
    await app.run('AAB');
    expect(location.hash).toBe('#/p/AAB');
    byName('Remove ABB').click();
    expect(location.hash).toBe('#/p/AAB');
    await reload();
    expect($('.result-pattern').textContent).toBe('AAB');
    expect(stored()).toEqual(['AAB']);
  });
});

describe('R2.1-2 two tabs on one storage', () => {
  /** Two pages on one localStorage, each in its own container. */
  const two = () => {
    document.body.innerHTML = '<div id="t1"></div><div id="t2"></div>';
    const opts = { yieldToPaint: () => Promise.resolve() };
    const t1 = mountApp(document.getElementById('t1')!, opts);
    const t2 = mountApp(document.getElementById('t2')!, opts);
    const inTab = (id: string) => ({
      entries: () => [...document.querySelectorAll<HTMLElement>(`#${id} .tried-list li`)].map((li) => li.dataset.form),
      button: (name: string) => document.querySelector<HTMLButtonElement>(`#${id} button[aria-label="${name}"]`)!,
      q: (sel: string) => document.querySelector<HTMLElement>(`#${id} ${sel}`)!,
    });
    return { t1, t2, d1: inTab('t1'), d2: inTab('t2') };
  };

  it("Manager's case: tab 1 runs A, B, ABB; tab 2 opens a link to ABABB; tab 1 runs AAB: nothing is lost", async () => {
    const { t1, t2, d1, d2 } = two();
    for (const p of ['A', 'B', 'ABB']) await t1.run(p);
    await t2.route('#/p/ABABB');
    expect(stored()).toEqual(['A', 'B', 'ABB', 'ABABB']);
    await t1.run('AAB');
    expect(stored()).toEqual(['A', 'B', 'ABB', 'ABABB', 'AAB']);
    expect(d1.entries()).toEqual(['ABABB', 'ABB', 'AAB', 'B', 'A']);
    // The goals' message names only what AAB solved; ABABB's goals came from the other tab, silently.
    expect(d1.q('.goal-status').textContent).toBe('Goal solved: Use more A than B, and still climb.');
    expect(d1.q('.goal-count').textContent).toBe('4 of 6 solved');
    expect(d1.q('.goal[data-goal="G1"] .goal-state').textContent).toBe('Solved with ABB.');
    // Tab 2 read the stored list when it ran ABABB; AAB reaches it with a storage event or its next change.
    expect(d2.entries()).toEqual(['ABABB', 'ABB', 'B', 'A']);
  });

  it('a stale tab\'s run adds one form to what is stored (the reviewer\'s case a)', async () => {
    const { t1, t2 } = two();
    await t1.run('ABB');
    await t1.run('ABABB');
    await t2.run('AAB');
    expect(stored()).toEqual(['ABB', 'ABABB', 'AAB']);
    await t1.run('ABABB');
    expect(stored()).toEqual(['ABB', 'ABABB', 'AAB']);
  });

  it('a stale tab does not bring back what the other removed (the reviewer\'s case b), and its Remove removes one form', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABABB","AABB"]');
    const { t2, d1, d2 } = two();
    d1.button('Remove AABB').click();
    expect(stored()).toEqual(['AAB', 'ABABB']);
    await t2.run('AABBB');
    expect(stored()).toEqual(['AAB', 'ABABB', 'AABBB']);
    expect(d2.entries()).not.toContain('AABB');
    // Tab 1 still shows AABBB's absence; its Remove of AAB keeps AABBB.
    d1.button('Remove AAB').click();
    expect(stored()).toEqual(['ABABB', 'AABBB']);
    expect(d1.entries()).toEqual(['ABABB', 'AABBB']);
    expect(d1.q('.list-status').textContent).toBe('Removed AAB. One goal is open again.');
  });

  it('the full-list check uses the stored list: at 499, the second tab\'s new form is refused', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 499)));
    const { t1, t2, d2 } = two();
    await t1.run('ABB');
    await t2.run('AAB');
    expect(stored()).toHaveLength(500);
    expect(stored()).toContain('ABB');
    expect(stored()).not.toContain('AAB');
    expect(d2.q('.result-full').textContent).toBe('Your list is full. Remove some to save more.');
    expect(d2.entries()).toContain('ABB');
  });

  it('a storage event from another tab redraws the list and the goals, keeps the focus on the same button, and says nothing (R2.1-4)', async () => {
    localStorage.setItem(LIST_KEY, '["A"]');
    const { t1, d2 } = two();
    const runA = d2.button('Run A');
    runA.focus();
    await t1.run('ABB');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(d2.entries()).toEqual(['ABB', 'A']);
    expect(d2.q('.goal-count').textContent).toBe('1 of 6 solved');
    expect(d2.q('.goal-status').textContent).toBe('');
    expect(document.activeElement).toBe(d2.button('Run A'));
    expect(document.activeElement).not.toBe(runA);
    // The reveal opens in the second tab too, since its list now holds a climber.
    expect(d2.q('.reveal').hidden).toBe(false);
    // Another key's event changes nothing.
    localStorage.setItem(LIST_KEY, '[]');
    window.dispatchEvent(new StorageEvent('storage', { key: 'hw-theme' }));
    expect(d2.entries()).toEqual(['ABB', 'A']);
  });
});

describe('R2.1-3 the bad-link message goes with the bad address', () => {
  it('a good address after a bad one clears it: home, About, a pattern', async () => {
    await app.route('#/p/ABC');
    expect($('.link-message').textContent).toBe("That link's pattern is not valid.");
    await app.route('#/');
    expect($('.link-message').textContent).toBe('');
    await app.route('#/p/ABB/0');
    await app.route('#/about');
    await app.route('#/');
    expect($('.link-message').textContent).toBe('');
    await app.route('#/p/abc');
    expect($('.link-message').textContent).toBe("That link's pattern is not valid.");
    await app.route('#/p/AB');
    expect($('.link-message').textContent).toBe('');
  });
});

describe('R2.1-1 round 2: an address the page already ran never puts a removed strategy back (D-31)', () => {
  /** Back to the previous history entry, and the page's own route for it, as the hashchange listener does. */
  const back = async () => {
    const popped = new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
    history.back();
    await popped;
    await app.route(location.hash);
  };

  it('each run marks its history entry with the strategy it ran', async () => {
    await app.run('BAB', 7);
    expect(history.state).toEqual({ ran: 'ABB' });
    expect(location.hash).toBe('#/p/BAB/7');
    await app.run('AAB');
    expect(history.state).toEqual({ ran: 'AAB' });
  });

  it('(e) Back to an older entry that ran ABB, after ABB was removed: the run shows, the list stays without it', async () => {
    for (const p of ['A', 'B', 'ABB']) await app.run(p);
    history.pushState(null, '', '#/about');
    await app.route('#/about');
    history.pushState(null, '', '#/');
    await app.route('#/');
    byName('Remove ABB').click();
    expect(stored()).toEqual(['A', 'B']);
    await back(); // #/about
    await back(); // #/p/ABB
    expect(location.hash).toBe('#/p/ABB');
    expect($('.result-pattern').textContent).toBe('ABB');
    expect(stored()).toEqual(['A', 'B']);
    expect(entries()).toEqual(['B', 'A']);
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect($('.result-not-listed').textContent).toBe('This run is not in your list. Press Run to add it.');
    // Run puts it back, as a deliberate run should.
    byName('Run').click();
    await settle();
    expect(stored()).toEqual(['A', 'B', 'ABB']);
    expect($('.result-not-listed')).toBeNull();
  });

  it('(e2) typed addresses: #/p/ABB, then #/p/AAB, Remove ABB, Back: ABB stays removed', async () => {
    history.pushState(null, '', '#/p/ABB');
    await app.route('#/p/ABB');
    history.pushState(null, '', '#/p/AAB');
    await app.route('#/p/AAB');
    expect(stored()).toEqual(['ABB', 'AAB']);
    byName('Remove ABB').click();
    expect(location.hash).toBe('#/p/AAB');
    await back();
    expect(location.hash).toBe('#/p/ABB');
    expect(stored()).toEqual(['AAB']);
  });

  it('(d) and the restored tab: an entry that ran the strategy, loaded again after another tab removed it, does not add it', async () => {
    history.replaceState({ ran: 'ABB' }, '', '#/p/ABB');
    localStorage.setItem(LIST_KEY, '["A","B"]');
    mount();
    await app.route(location.hash);
    expect($('.result-pattern').textContent).toBe('ABB');
    expect(stored()).toEqual(['A', 'B']);
    // Another form of it on the same entry: a rotation with a seed.
    history.replaceState({ ran: 'ABB' }, '', '#/p/bab/9');
    mount();
    await app.route(location.hash);
    expect(stored()).toEqual(['A', 'B']);
  });

  it('the nearest cases: a fresh link (no state) adds, as D-23 says; an entry that ran another strategy adds; a form still listed stays', async () => {
    history.replaceState(null, '', '#/p/ABB');
    await app.route(location.hash);
    expect(stored()).toEqual(['ABB']);
    expect($('.result-not-listed')).toBeNull();
    history.replaceState({ ran: 'AAB' }, '', '#/p/ABABB');
    await app.route(location.hash);
    expect(stored()).toEqual(['ABB', 'ABABB']);
    history.replaceState({ ran: 'ABB' }, '', '#/p/ABB');
    mount();
    await app.route(location.hash);
    expect(stored()).toEqual(['ABB', 'ABABB']);
    expect($('.result-not-listed')).toBeNull();
    // A state that is not the page's own is read as none.
    history.replaceState('something else', '', '#/p/AAB');
    await app.route(location.hash);
    expect(stored()).toEqual(['ABB', 'ABABB', 'AAB']);
  });

  it('runs on the page itself (the box, the game buttons, a list entry, the nudge) always add, whatever the entry ran', async () => {
    history.replaceState({ ran: 'ABB' }, '', '#/p/ABB');
    $<HTMLInputElement>('#pattern').value = 'ABB';
    $<HTMLFormElement>('form').requestSubmit();
    await settle();
    expect(stored()).toEqual(['ABB']);
    history.replaceState({ ran: 'A' }, '', '#/p/A');
    byName('Play game A').click();
    await settle();
    expect(stored()).toEqual(['ABB', 'A']);
  });

  it('(d) live: another tab removes the strategy this tab\'s address names, and the address loses it; another removal keeps it', async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB","A"]');
    mount();
    await app.run('ABB');
    expect(location.hash).toBe('#/p/ABB');
    localStorage.setItem(LIST_KEY, '["ABB","A"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(location.hash).toBe('#/p/ABB');
    localStorage.setItem(LIST_KEY, '["A"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(location.hash).toBe('');
    expect(entries()).toEqual(['A']);
    // A storage event that changes nothing leaves everything as it is.
    history.replaceState(history.state, '', '#/p/A');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(location.hash).toBe('#/p/A');
  });
});

describe('R2.2-1 the focused row removed by another tab', () => {
  it('the focus goes to the list heading, not to the page', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","A"]');
    mount();
    byName('Run AAB').focus();
    localStorage.setItem(LIST_KEY, '["A"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(entries()).toEqual(['A']);
    expect(document.activeElement).toBe($('#list-heading'));
  });

  it('the nearest case: focus outside the list stays where it is', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","A"]');
    mount();
    byName('Play game A').focus();
    localStorage.setItem(LIST_KEY, '["A"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(document.activeElement).toBe(byName('Play game A'));
  });
});
