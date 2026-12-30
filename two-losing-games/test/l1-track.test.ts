// @vitest-environment jsdom
/**
 * L-1 (acceptance/launch.md, "Live check, 2026-12-30"; D-82): the deploy adds `hw-events.js` as a deferred tag after
 * the page's module script, so a link opened as a fresh page draws its run, and the reveal, before
 * `window.hintwise.track` exists. Those events wait until the document has been parsed (`DOMContentLoaded`) or, at the
 * latest, `load`. Here the document is held "interactive" while the page is drawn, as on the deploy, and the tracker
 * is defined afterwards, as the deferred script does.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIST_KEY } from '../src/lib/device-list';
import { track, WAITING_MAX } from '../src/lib/track';
import { mountApp, type App } from '../src/ui/app';

const html = readFileSync('index.html', 'utf8');
const body = () => html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
let app: App;
let state: DocumentReadyState = 'interactive';
let sent: string[] = [];

/** The deploy's script running: from now on there is a tracker, which records each event and its props. */
const trackerArrives = () => {
  window.hintwise = { track: (name, props) => void sent.push(props ? `${name} ${JSON.stringify(props)}` : name) };
};
const parsed = () => document.dispatchEvent(new Event('DOMContentLoaded'));
const loaded = () => {
  state = 'complete';
  window.dispatchEvent(new Event('load'));
};
const mount = () => {
  document.body.innerHTML = body();
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve() });
};

beforeEach(() => {
  state = 'interactive';
  sent = [];
  delete window.hintwise;
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
  window.scrollTo = () => undefined;
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(() => {
  // Whatever still waits goes or is dropped, so no test leaves events for the next.
  loaded();
  delete window.hintwise;
  delete (document as { readyState?: unknown }).readyState;
});

describe('L-1 the first draw\'s events wait for the deploy\'s tracker', () => {
  it('the named case: #/p/ABB opened as a fresh page: pattern_run and why_shown reach the tracker once, after it has run, with no pattern or seed', async () => {
    history.replaceState(null, '', '#/p/ABB');
    mount();
    await app.route('#/p/ABB', { first: true });
    expect($result()).toBe('ABB');
    expect(sent).toEqual([]);
    trackerArrives();
    parsed();
    // The run's goal, solved in the same draw, waits with them (G1: a pattern that climbs).
    expect(sent).toEqual(['pattern_run {"length":3,"verdict":"Climbs"}', 'goal_solved {"goal":"G1"}', 'why_shown']);
    // Neither the load nor a second DOMContentLoaded sends them again.
    parsed();
    loaded();
    expect(sent.filter((e) => e.startsWith('pattern_run'))).toHaveLength(1);
    expect(sent.filter((e) => e === 'why_shown')).toHaveLength(1);
    expect(sent).toHaveLength(3);
    expect(sent.join(' ')).not.toMatch(/ABB|seed/);
  });

  it('another form: a reload with a climbing pattern in the list sends why_shown once; a link with a seed (#/p/AAB/7) sends its run without the seed', async () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    mount();
    await app.route('', { first: true });
    expect(document.querySelector('.reveal')).not.toBeNull();
    trackerArrives();
    parsed();
    expect(sent).toEqual(['why_shown']);
    loaded();
    // The seeded link, on a fresh page of its own.
    state = 'interactive';
    sent = [];
    delete window.hintwise;
    localStorage.clear();
    history.replaceState(null, '', '#/p/AAB/7');
    mount();
    await app.route('#/p/AAB/7', { first: true });
    trackerArrives();
    parsed();
    const runs = sent.filter((e) => e.startsWith('pattern_run'));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatch(/^pattern_run \{"length":3,"verdict":"[A-Za-z]+"\}$/);
    expect(sent.join(' ')).not.toMatch(/7|AAB/);
  });

  it('the nearest case: an event after the page has loaded (a run by its button) goes at once, as before', async () => {
    trackerArrives();
    loaded();
    mount();
    await app.route('', { first: true });
    await app.run('AAB');
    expect(sent.filter((e) => e.startsWith('pattern_run'))).toHaveLength(1);
  });
});

describe('L-1 track() itself', () => {
  it("RL1.1-2, the named case (the Reviewer's test): an event made after hw-events.js has run, before DOMContentLoaded, goes after the waiting ones", () => {
    track({ name: 'pattern_run', props: { length: 3, verdict: 'Climbs' } }); // the module script's first draw
    window.hintwise = { track: (n) => void sent.push(n) }; // hw-events.js runs
    track({ name: 'why_shown' }); // a task before DOMContentLoaded
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(sent).toEqual(['pattern_run', 'why_shown']);
  });

  it('RL1.1-2, another form: several waiting, two made in the window, then load: all once, in the order made', () => {
    track({ name: 'pattern_run', props: { length: 3, verdict: 'Climbs' } });
    track({ name: 'goal_solved', props: { goal: 'G1' } });
    window.hintwise = { track: (n) => void sent.push(n) };
    track({ name: 'why_shown' });
    track({ name: 'link_copied', props: { kind: 'pattern' } });
    parsed();
    loaded();
    expect(sent).toEqual(['pattern_run', 'goal_solved', 'why_shown', 'link_copied']);
  });

  it('RL1.1-2, the nearest case: nothing waiting and a tracker there: an event goes at once, alone', () => {
    window.hintwise = { track: (n) => void sent.push(n) };
    track({ name: 'why_shown' });
    expect(sent).toEqual(['why_shown']);
    parsed();
    expect(sent).toEqual(['why_shown']);
  });

  it('a tracker only by load: the waiting events go then, in order, at most 20', () => {
    for (let i = 0; i < WAITING_MAX + 5; i++) track({ name: 'link_copied', props: { kind: i % 2 ? 'challenge' : 'pattern' } });
    track({ name: 'why_shown' });
    parsed();
    expect(sent).toEqual([]);
    trackerArrives();
    loaded();
    expect(sent).toHaveLength(WAITING_MAX);
    expect(sent[0]).toBe('link_copied {"kind":"pattern"}');
    expect(sent[1]).toBe('link_copied {"kind":"challenge"}');
  });

  it('no tracker by load (a build without the deploy\'s script): the waiting events are dropped, and later ones are not kept', () => {
    track({ name: 'why_shown' });
    loaded();
    track({ name: 'goal_solved', props: { goal: 'G1' } });
    trackerArrives();
    window.dispatchEvent(new Event('load'));
    parsed();
    expect(sent).toEqual([]);
  });

  it('a tracker already there goes at once; one that throws breaks nothing, waiting or not', () => {
    trackerArrives();
    track({ name: 'goal_solved', props: { goal: 'G2' } });
    expect(sent).toEqual(['goal_solved {"goal":"G2"}']);
    window.hintwise = {
      track: () => {
        throw new Error('blocked');
      },
    };
    expect(() => track({ name: 'why_shown' })).not.toThrow();
    delete window.hintwise;
    track({ name: 'why_shown' });
    window.hintwise = {
      track: () => {
        throw new Error('blocked');
      },
    };
    expect(() => parsed()).not.toThrow();
  });
});

function $result() {
  return document.querySelector('.result-pattern')?.textContent;
}
