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
  it('says up front that only 1 of the 2 fixes fits, and which one does not', () => {
    view = mount(['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8']);
    expect(view.button().textContent).toBe('Apply 1 of 2 fixes');
    const plan = view.host.querySelector('p.fix-plan').textContent;
    expect(plan).toContain('The fix for #3a6ea5 cannot go in with the others. Once #e55c53 replaces #c8423b, no lightness of it reaches 4.5:1 without a new clash;');
    expect(plan).toContain('nearly identical to #e55c53 under achromatopsia');
  });

  it('applies the fix that fits and leaves a message naming the one it could not apply', () => {
    view = mount(['#1e2230', '#c8423b', '#7bc96f', '#3a6ea5', '#d9a441', '#e8e4d8']);
    view.click();
    expect(view.edits).toEqual([{ type: 'edit', id: 'c1', hex: '#e55c53' }]);
    const status = view.host.querySelector('[role="status"]').textContent;
    expect(status).toMatch(/^Applied 1 of 2 fixes\. The fix for #3a6ea5 cannot go in with the others\. Once /);
    // The blue's row now says there is no safe fix, and there is no second "Apply all".
    expect(view.host.textContent).toContain('no safe fix');
    expect(view.button()).toBeUndefined();
  });

  it('applies every fix when they all fit together, and says so', () => {
    view = mount(['#ffffff', '#d7995a', '#b79666', '#923c16']);
    expect(view.button().textContent).toBe('Apply all 2 fixes');
    expect(view.host.querySelector('p.fix-plan')).toBeNull();
    view.click();
    expect(view.edits.map((e) => e.id)).toEqual(['c1', 'c2']);
    expect(view.host.querySelector('[role="status"]').textContent).toBe('Applied all 2 fixes.');
  });

  it('applies all of the default palette it can: the forest preset at 4.5:1 fits 1 of 3', () => {
    view = mount(['#1b2a20', '#3e8948', '#d95763', '#f4d35e', '#4e91d9', '#8a6f4d', '#e8e3d3']);
    expect(view.button().textContent).toBe('Apply 1 of 3 fixes');
    view.click();
    expect(view.edits).toHaveLength(1);
    expect(view.host.querySelector('[role="status"]').textContent).toMatch(/^Applied 1 of 3 fixes\. The fix for #d95763 .* The fix for #8a6f4d /);
  });
});
