// @vitest-environment jsdom
// Milestone 2 on the page: the movement (AC-18), real numbers (AC-19), the proof (AC-20),
// "How it works" (AC-21) and the live region (AC-22).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { trace } from '../src/core/network';
import { randomList } from '../src/core/numbers';
import { ADD_MAX, REPLAY_MAX, replayStep } from '../src/ui/motion';
import { FIXTURES, pairs, seeded } from './helpers';
import { animations, openPage, setReduceMotion, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const animated = (sel: string) => animations.filter((a) => a.el.matches(sel));

afterEach(() => setReduceMotion(false));

describe('the live region (AC-22; R1.1-2)', () => {
  it('is in the page, empty and not hidden, before its first message', async () => {
    const p = await openPage('#/hole/3');
    const live = p.$$('[aria-live]');
    expect(live).toHaveLength(1);
    const region = live[0];
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toBe('');
    expect(region.closest('[hidden], [aria-hidden="true"]')).toBeNull();
    // Hidden from sight by clipping, never by display or visibility (which would take it out of the tree).
    const css = readFileSync('src/styles.css', 'utf8');
    for (const cls of region.classList) {
      const rules = [...css.matchAll(new RegExp(`\\.${cls}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join(';');
      expect(rules).not.toMatch(/display:\s*none|visibility:\s*hidden/);
    }
    // The visible notice is no live region of its own: one region speaks.
    expect(p.$('.notice').hasAttribute('role')).toBe(false);
  });

  it('says each change once: an add, Undo, Clear, Undo after Clear, and the add that sorts', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    expect(p.live()).toBe('Comparator 1-2 added. 10 of 16 inputs still come out wrong.');
    addAll(p, '34');
    expect(p.live()).toBe('Comparator 3-4 added. 9 of 16 inputs still come out wrong.');
    p.button('Undo')!.click();
    expect(p.live()).toBe('Comparator removed. 10 of 16 inputs still come out wrong.');
    p.button('Clear')!.click();
    expect(p.live()).toBe('All comparators cleared. 11 of 16 inputs come out wrong.');
    p.button('Undo')!.click();
    expect(p.live()).toBe('Network put back. 10 of 16 inputs still come out wrong.');
    addAll(p, '34 13 24 23');
    expect(p.live()).toBe('Sorted in 5 strokes. Par.');
  });

  it('says nothing for what is no change to the network: a choice, a hover, Replay, a resize, a change of hole', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '13');
    const said = p.$('[aria-live]').textContent;
    p.wireButton(2).click();
    p.key(document.body, 'Escape');
    p.pointer('pointermove', 2);
    p.button('Replay')!.click();
    window.dispatchEvent(new Event('resize'));
    await p.click(p.holeButton(4));
    await p.click(p.holeButton(3));
    expect(p.$('[aria-live]').textContent).toBe(said);
  });

  it('says a refusal, and says it again when it is repeated', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    p.wireButton(1).click();
    const first = p.$('[aria-live]').textContent;
    expect(p.live()).toBe('This hole sorts. Undo or Clear to keep playing.');
    p.wireButton(1).click();
    const second = p.$('[aria-live]').textContent;
    expect(second?.trimEnd()).toBe(first?.trimEnd());
    // The text differs (a trailing no-break space), so a screen reader says it again.
    expect(second).not.toBe(first);
    p.wireButton(2).click();
    expect(p.$('[aria-live]').textContent).toBe(first);
  });

  it('the 40-comparator refusal too', async () => {
    const p = await openPage('#/hole/7');
    for (let i = 0; i < 40; i++) addAll(p, '12');
    p.wireButton(3).click();
    expect(p.live()).toBe('40 comparators is the limit on a hole. Undo or Clear.');
  });

  it('is emptied when the play screen is left, so nothing stale is said on return', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '13');
    await p.go('#/how');
    await p.go('#/hole/3');
    expect(p.live()).toBe('');
  });
});

describe('the movement (AC-18)', () => {
  it('after an add, the trace up to the new comparator is drawn at once: only its step, the segment after it and the outputs move, within 0.5 s', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '34 13');
    animations.length = 0;
    addAll(p, '12');
    const length = 3;
    expect(animated('[data-col]').map((a) => a.el.getAttribute('data-col'))).toEqual([String(length), String(length), String(length), String(length)]);
    expect(animated('.comparator').map((a) => a.el.getAttribute('data-index'))).toEqual([String(length - 1)]);
    for (const a of animated('[data-step]')) expect(a.el.getAttribute('data-step')).toBe(String(length - 1));
    const outs = animated('[data-out]');
    expect(outs.length).toBeGreaterThanOrEqual(4);
    for (const a of animations) expect(a.delay + a.duration).toBeLessThanOrEqual(ADD_MAX);
    // The count, the status and the live region are already written.
    expect(p.text('.failing')).toMatch(/of 16 inputs/);
    expect(p.live()).toMatch(/^Comparator 1-2 added\./);
  });

  it('after Undo, Clear and Undo after Clear, the trace is drawn at once', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    for (const name of ['Undo', 'Clear', 'Undo']) {
      animations.length = 0;
      p.button(name)!.click();
      expect(animations, name).toEqual([]);
    }
  });

  it('"Replay" runs the whole trace at 250 ms per comparator, or faster so that it takes at most 3 s', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    animations.length = 0;
    p.button('Replay')!.click();
    const segs = animated('[data-col]');
    expect(new Set(segs.map((a) => a.el.getAttribute('data-col')))).toEqual(new Set(['0', '1', '2']));
    for (const a of segs) expect(a.delay).toBe(Number(a.el.getAttribute('data-col')) * 250);
    expect(Math.max(...animations.map((a) => a.delay + a.duration))).toBeLessThanOrEqual(3 * 250 + 150);

    const q = await openPage('#/hole/7');
    for (let i = 0; i < 20; i++) addAll(q, '12 23');
    animations.length = 0;
    q.button('Replay')!.click();
    expect(replayStep(40)).toBeLessThan(250);
    expect(Math.max(...animations.map((a) => a.delay + a.duration))).toBeLessThanOrEqual(REPLAY_MAX);
    expect(animated('[data-col]')).toHaveLength(8 * 41);
  });

  it('only draws a line by its dashes and fades in: no colour is moved', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    p.button('Replay')!.click();
    for (const a of animations) {
      for (const f of a.frames) expect(Object.keys(f).every((k) => ['strokeDasharray', 'strokeDashoffset', 'strokeLinecap', 'opacity'].includes(k))).toBe(true);
    }
  });

  it('with prefers-reduced-motion: reduce, every trace is drawn at once', async () => {
    setReduceMotion(true);
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    p.button('Replay')!.click();
    addAll(p, '34 13 24 23');
    p.button('Another list')!.click();
    expect(animations).toEqual([]);
  });

  it('a mouse move with no chosen wire does not redraw the board (it would stop the movement)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const before = p.$('[data-comparator]');
    p.pointer('pointermove', 3);
    expect(p.$('[data-comparator]')).toBe(before);
    p.wireButton(1).click();
    p.pointer('pointermove', 2);
    expect(p.$$('.preview')).toHaveLength(1);
  });
});

describe('real numbers on a hole that has just sorted (AC-19)', () => {
  it('runs n different numbers from 1 to 99 through the network, and says them, sorted', async () => {
    const random = seeded(77);
    const p = await openPage('#/hole/3', random);
    addAll(p, FIXTURES[4]);
    const expected = randomList(4, seeded(77));
    const input = p.$$('[data-input]').map((t) => Number(t.textContent));
    expect(input).toEqual(expected);
    const sorted = [...expected].sort((a, b) => a - b);
    expect(p.$$('[data-output]').map((t) => Number(t.textContent))).toEqual(sorted);
    expect(p.text('.numbers-message')).toBe(`Real numbers, same network: ${expected.join(' ')} comes out ${sorted.join(' ')}.`);
    // The numbers move as in Replay; the solved message does not wait for them.
    expect(animated('[data-col]').map((a) => a.delay)).toContain(5 * 250);
    expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
    // The values a swap leaves are written after it.
    const t = trace(pairs(FIXTURES[4]), expected);
    const labels = p.$$('.number-label').map((l) => Number(l.textContent));
    expect(labels.length).toBe(2 * t.swaps.filter(Boolean).length);
  });

  it('"Another list" runs a new list, which moves as in Replay', async () => {
    const p = await openPage('#/hole/2', seeded(3));
    addAll(p, FIXTURES[3]);
    const first = p.text('.numbers-message');
    animations.length = 0;
    p.button('Another list')!.click();
    expect(p.text('.numbers-message')).not.toBe(first);
    expect(p.text('.numbers-message')).toMatch(/^Real numbers, same network: \d+ \d+ \d+ comes out \d+ \d+ \d+\.$/);
    expect(animated('[data-col]').length).toBe(3 * 4);
  });
});

describe('the proof on a solved hole (AC-20)', () => {
  it('says why 2^n inputs prove it, that par cannot be beaten, and links to #/how', async () => {
    const p = await openPage('#/hole/7');
    addAll(p, FIXTURES[8]);
    expect(p.text('.proof-message')).toBe('256 inputs of 0s and 1s are enough to prove this network sorts every list of 8 numbers.');
    expect(p.text('.par-message')).toMatch(/^Par 19 cannot be beaten: it is a proven minimum\./);
    expect(p.$('.par-message a').getAttribute('href')).toBe('#/how');
  });
});

describe('"How it works" (AC-21)', () => {
  it('has its headings, the pars table, the proven sentence and the link, drawn whole with no request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const p = await openPage('#/how');
    expect(p.$$('h2').map((x) => x.textContent)).toEqual(['The rules', 'What a comparator does', 'Why 0s and 1s are enough', 'Pars']);
    expect(p.$$('table th').map((x) => x.textContent)).toEqual(['Wires', 'Par', 'Checked here or cited']);
    const rows = p.$$('table tbody tr').map((r) => [...r.children].map((c) => c.textContent));
    expect(rows.map((r) => [r[0], r[1]])).toEqual([
      ['2', '1'],
      ['3', '3'],
      ['4', '5'],
      ['5', '9'],
      ['6', '12'],
      ['7', '16'],
      ['8', '19'],
    ]);
    for (const r of rows.slice(0, 5)) expect(r[2]).toMatch(/^Checked here/);
    for (const r of rows.slice(5)) expect(r[2]).toMatch(/^Cited/);
    expect(p.text('.how')).toContain('All seven pars are proven results');
    expect(p.$$('a').map((a) => a.getAttribute('href'))).toContain('https://en.wikipedia.org/wiki/Sorting_network');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('is reached by the header link "How it works", which is marked current there', async () => {
    const html = readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '');
    const root = document.getElementById('app')!;
    const { mountApp } = await import('../src/ui/app');
    const link = [...document.querySelectorAll('header a')].find((a) => a.textContent === 'How it works')!;
    expect(link.getAttribute('href')).toBe('#/how');
    if (window.location.hash !== '#/how') {
      const changed = new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
      window.location.hash = '#/how';
      await changed;
    }
    mountApp({ root });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('h1')!.textContent).toBe('How it works');
    const back = new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
    window.location.hash = '#/';
    await back;
    expect(link.hasAttribute('aria-current')).toBe(false);
  });
});
