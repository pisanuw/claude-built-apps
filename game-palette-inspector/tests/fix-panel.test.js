// @vitest-environment jsdom
// "Apply all" in the Fix studio: it applies every listed fix that still fits once the others are in,
// and says which one it leaves out and why (it used to apply 1 of 2 with no message).
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import FixPanel from '../src/components/FixPanel.jsx';

const withIds = (hexes) => hexes.map((hex, i) => ({ id: `c${i}`, hex }));

function mount(hexes, target = 4.5) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const edits = [];
  let colors = withIds(hexes);
  const draw = () => act(() => root.render(createElement(FixPanel, { colors, bgIndex: 0, target, dispatch })));
  // A reducer like App's: edit one colour by id, then draw again.
  function dispatch(a) {
    edits.push(a);
    colors = colors.map((c) => (c.id === a.id ? { ...c, hex: a.hex } : c));
  }
  draw();
  return {
    host,
    edits,
    button: () => [...host.querySelectorAll('button.btn--primary')][0],
    click() {
      act(() => this.button().click());
      draw();
    },
    unmount: () => act(() => root.unmount()),
  };
}

let view;
beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  view?.unmount();
  view?.host.remove();
});

describe('Apply all', () => {
  const HUD = ['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8'];

  it('applies both fixes of the guide\'s palette, and says the pair already looks alike', () => {
    view = mount(HUD);
    expect(view.button().textContent).toBe('Apply all 2 fixes');
    const note = view.host.querySelector('p.fix-plan').textContent;
    expect(note).toBe(
      '#c8423b and #3a6ea5 already look nearly identical under achromatopsia (the Confusion report lists the pair), and their fixes keep them so. Give one of each such pair a second cue, such as a shape, an icon or an outline.',
    );
    view.click();
    expect(view.edits).toEqual([
      { type: 'edit', id: 'c1', hex: '#e55c53' },
      { type: 'edit', id: 'c3', hex: '#588cc5' },
    ]);
    expect(view.host.querySelector('[role="status"]').textContent).toBe(
      'Applied all 2 fixes. #e55c53 and #588cc5 still look nearly identical under achromatopsia, as #c8423b and #3a6ea5 did. Give one of each such pair a second cue, such as a shape, an icon or an outline.',
    );
    expect(view.button()).toBeUndefined();
  });

  it('says up front which fix Apply all leaves out, and why: the default preset gets 2 of 3', () => {
    view = mount(['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3']);
    expect(view.button().textContent).toBe('Apply 2 of 3 fixes');
    const notes = [...view.host.querySelectorAll('p.fix-plan')].map((p) => p.textContent).join(' ');
    expect(notes).toContain('Apply all leaves out the fix for #8a6f4d. Once #63ae6b replaces #3e8948 and #fa757e replaces #d95763, no lightness of it reaches 4.5:1 without a new clash;');
    // Review RGP.2-2: other lightnesses can fit all three, so the note says what Apply all does, not that it cannot be done.
    expect(notes).toContain('Apply all gives each color in turn the nearest lightness that passes; other lightnesses may let every fix fit.');
    expect(notes).not.toContain('cannot go in');
    expect(notes).not.toContain('one at a time');
    view.click();
    expect(view.edits.map((e) => e.id)).toEqual(['c1', 'c2']);
    expect(view.host.querySelector('[role="status"]').textContent).toMatch(/^Applied 2 of 3 fixes\. Apply all left out the fix for #8a6f4d\. /);
  });

  it('applies every fix when they all fit together, and says so', () => {
    view = mount(['#ffffff', '#d7995a', '#b79666', '#923c16']);
    expect(view.button().textContent).toBe('Apply all 2 fixes');
    expect(view.host.querySelector('p.fix-plan')).toBeNull();
    view.click();
    expect(view.edits.map((e) => e.id)).toEqual(['c1', 'c2']);
    expect(view.host.querySelector('[role="status"]').textContent).toBe('Applied all 2 fixes.');
  });
});
