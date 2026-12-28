// @vitest-environment jsdom
// AC-34: by keyboard, a link or button that opens another screen leaves the focus on that screen's heading,
// never on the page (the "How it works and back" step of the keyboard walk).
import { describe, expect, it } from 'vitest';
import { FIXTURES, pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const link = (p: Page, name: string) => p.$$<HTMLAnchorElement>('a').find((a) => a.textContent === name) as HTMLAnchorElement;
/** Follows a link as the browser does from the keyboard: the link keeps the focus while the address changes. */
async function follow(p: Page, a: HTMLAnchorElement) {
  a.focus();
  expect(document.activeElement).toBe(a);
  await p.go(a.getAttribute('href') as string);
}

describe('the focus after a change of screen (AC-34)', () => {
  it('"Why 0s and 1s are enough" on a solved hole opens "How it works" with the focus on its heading', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    await follow(p, link(p, 'Why 0s and 1s are enough'));
    expect(window.location.hash).toBe('#/how');
    const h1 = p.$('h1');
    expect(document.activeElement).toBe(h1);
    expect(h1.getAttribute('tabindex')).toBe('-1');
  });

  it('"Back to the course" returns to the hole with the focus on its title', async () => {
    const p = await openPage('#/how');
    await follow(p, link(p, 'Back to the course'));
    expect(document.activeElement).toBe(p.$('.hole-title'));
    expect(p.text('.hole-title')).toBe('Hole 3: 4 wires');
  });

  it('"Go to the course" on a page that does not exist, likewise', async () => {
    const p = await openPage('#/hole/9');
    await follow(p, link(p, 'Go to the course'));
    expect(document.activeElement).toBe(p.$('.hole-title'));
  });

  it('the nearest cases: a focus outside the screen (the header\'s link) or on the page itself stays where it is', async () => {
    const p = await openPage('#/hole/3');
    const header = document.createElement('a');
    header.href = '#/how';
    document.body.prepend(header);
    header.focus();
    await p.go('#/how');
    expect(document.activeElement).toBe(header);
    header.blur();
    await p.go('#/hole/2');
    expect(document.activeElement).toBe(document.body);
    // A change of hole keeps the play screen: a focused hole button stays focused.
    const hole4 = p.holeButton(4);
    hole4.focus();
    await p.click(hole4);
    expect(document.activeElement).toBe(hole4);
    header.remove();
  });
});

describe('CR-5: the boxes that may scroll outside the board are in the tab order, as named groups', () => {
  const box = (el: Element | null) => [el?.getAttribute('tabindex'), el?.getAttribute('role'), el?.getAttribute('aria-label')];

  it('the scorecard\'s table on the play screen', async () => {
    const p = await openPage('#/hole/3');
    expect(box(p.$('.scorecard .table-box'))).toEqual(['0', 'group', 'Scorecard table']);
    expect(p.$('.scorecard .table-box table')).toBeTruthy();
  });

  it('their scores table, and each network once shown, on a friend\'s card', async () => {
    const p = await openPage('#/card/v1/2-12~4-1234132423');
    expect(box(p.$('.their-card .table-box'))).toEqual(['0', 'group', 'Their scores table']);
    expect(p.$$('.their-board')).toHaveLength(0);
    p.button('Show their network (spoils hole 3)')!.click();
    expect(p.$$('.their-board').map(box)).toEqual([['0', 'group', 'Their network for hole 3']]);
    // The words above the drawing keep the focus when it is shown; the box is the next stop.
    expect(document.activeElement?.textContent).toBe('Hole 3, 5 strokes: 1-2, 3-4, 1-3, 2-4, 2-3.');
  });
});
