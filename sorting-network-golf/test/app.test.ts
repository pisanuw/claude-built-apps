// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { FIXTURES, pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

/** Adds comparators by pressing the wire buttons. */
function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}

describe('a first visit (AC-3)', () => {
  it('shows hole 3 with Strokes 0, Par 5, the failing line, the instruction, and seven unlocked hole buttons (CR-2)', async () => {
    const p = await openPage('#/');
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    expect(p.text('.strokes')).toBe('Strokes 0');
    expect(p.text('.par')).toBe('Par 5');
    expect(p.text('.failing')).toBe('11 of 16 inputs of 0s and 1s come out wrong');
    expect(p.text('.hint')).toBe('Click one wire, then another, to join them with a comparator.');
    const holes = p.$$<HTMLButtonElement>('.holes button');
    expect(holes).toHaveLength(7);
    holes.forEach((b, i) => {
      expect(b.tagName).toBe('BUTTON');
      expect(b.disabled).toBe(false);
      // Milestone 5: a space between the number and the wires, so the name contains the visible text (D-54).
      expect(b.textContent).toBe(`${i + 1} ${i + 2} wires`);
      expect(b.getAttribute('aria-label')).toBe(`Hole ${i + 1}, ${i + 2} wires`);
    });
    expect(holes[2].getAttribute('aria-current')).toBe('true');
    expect(holes.filter((b) => b.hasAttribute('aria-current'))).toHaveLength(1);
  });

  it('an empty address opens hole 3 too, and an explicit #/hole/1 still opens hole 1 (the two-wire hole)', async () => {
    const p = await openPage('');
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    const q = await openPage('#/hole/1');
    expect(q.text('h1')).toBe('Hole 1: 2 wires');
    expect(q.text('.par')).toBe('Par 1');
    expect(q.text('.failing')).toBe('1 of 4 inputs of 0s and 1s comes out wrong');
    expect(q.holeButton(1).getAttribute('aria-current')).toBe('true');
    // From there, #/ keeps the hole last played.
    await q.go('#/');
    expect(q.text('h1')).toBe('Hole 1: 2 wires');
  });
});

describe('adding comparators by mouse and touch on the rows (AC-4)', () => {
  it('a click anywhere along wire 1 then wire 3 adds 1-3 at the right; 3 then 1 too', async () => {
    const p = await openPage('#/hole/3');
    p.pointer('pointerdown', 0, { dy: 20 });
    p.pointer('pointerup', 0, { dy: 20 });
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('true');
    p.pointer('pointerdown', 2, { x: 200, dy: -20 });
    p.pointer('pointerup', 2, { x: 200, dy: -20 });
    expect(p.network()).toBe('1-3');
    expect(p.strokes()).toBe(1);
    p.pointer('pointerdown', 2);
    p.pointer('pointerup', 2);
    p.pointer('pointerdown', 0);
    p.pointer('pointerup', 0);
    expect(p.network()).toBe('1-3 1-3');
    expect(p.strokes()).toBe(2);
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('false');
    expect(p.wireButton(3).getAttribute('aria-pressed')).toBe('false');
  });

  it('a mouse drag from one wire to another adds that comparator, drawn to the right of the others', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    p.pointer('pointerdown', 3);
    p.pointer('pointermove', 1);
    expect(p.$$('.preview')).toHaveLength(1);
    p.pointer('pointerup', 1);
    expect(p.network()).toBe('1-2 2-4');
    const xs = p.$$('[data-comparator] .comp').map((l) => Number(l.getAttribute('x1')));
    expect(xs[1]).toBeGreaterThan(xs[0]);
    p.pointer('pointerleave', 1);
  });

  it('pressing the chosen wire again clears the choice: a click, its button, Enter on it, or its digit', async () => {
    const p = await openPage('#/hole/3');
    const board = p.$('.board');
    const ways: [string, () => void][] = [
      ['a click on its row', () => (p.pointer('pointerdown', 1), p.pointer('pointerup', 1))],
      ['its button', () => p.wireButton(2).click()],
      ['its digit', () => p.key(board, '2')],
    ];
    for (const [, first] of ways) {
      for (const [name, again] of ways) {
        first();
        expect(p.wireButton(2).getAttribute('aria-pressed'), name).toBe('true');
        again();
        expect(p.wireButton(2).getAttribute('aria-pressed'), name).toBe('false');
        expect(p.strokes()).toBe(0);
      }
    }
  });

  it('a tap chooses a wire; a swipe or a cancelled press does not', async () => {
    const p = await openPage('#/hole/7');
    p.pointer('pointerdown', 0, { pointerType: 'touch', x: 100 });
    p.pointer('pointermove', 0, { pointerType: 'touch', x: 130 });
    p.pointer('pointerup', 0, { pointerType: 'touch', x: 130 });
    p.pointer('pointerdown', 1, { pointerType: 'touch' });
    p.pointer('pointercancel', 1, { pointerType: 'touch' });
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);
    p.pointer('pointerdown', 0, { pointerType: 'touch' });
    p.pointer('pointerup', 0, { pointerType: 'touch' });
    p.pointer('pointerdown', 7, { pointerType: 'touch' });
    p.pointer('pointerup', 7, { pointerType: 'touch' });
    expect(p.network()).toBe('1-8');
  });

  it('Escape, Undo, Clear and a change of hole clear the choice', async () => {
    const p = await openPage('#/hole/3');
    p.wireButton(1).click();
    p.key(document.body, 'Escape');
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('false');
    p.key(document.body, 'Escape'); // nothing chosen: nothing happens

    addAll(p, '12');
    p.wireButton(3).click();
    p.button('Undo')!.click();
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);

    addAll(p, '12');
    p.wireButton(3).click();
    p.button('Clear')!.click();
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);

    p.wireButton(3).click();
    await p.click(p.holeButton(4));
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);
    await p.click(p.holeButton(3));
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);
  });
});

describe('the keyboard (AC-5)', () => {
  it('Enter on "Wire 1" and "Wire 3" adds 1-3 (a button press is a click); Ctrl+Z and Cmd+Z undo', async () => {
    const p = await openPage('#/hole/3');
    expect(p.wireButton(1).getAttribute('aria-label')).toBe('Wire 1');
    expect(p.wireButton(1).type).toBe('button');
    p.wireButton(1).click();
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('true');
    p.wireButton(3).click();
    expect(p.network()).toBe('1-3');
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('false');
    const e = p.key(document.body, 'z', { ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(p.network()).toBe('');
    addAll(p, '13');
    p.key(document.body, 'z', { metaKey: true });
    expect(p.network()).toBe('');
    // Shift or Alt with Z is not Undo.
    addAll(p, '13');
    p.key(document.body, 'Z', { ctrlKey: true, shiftKey: true });
    p.key(document.body, 'z', { ctrlKey: true, altKey: true });
    expect(p.network()).toBe('1-3');
  });

  it('with the focus on the board or a wire button, the digits 1 then 3 add 1-3', async () => {
    const p = await openPage('#/hole/3');
    const board = p.$('.board');
    expect(board.tabIndex).toBe(0);
    p.key(board, '1');
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('true');
    p.key(board, '3');
    expect(p.network()).toBe('1-3');
    p.key(p.wireButton(2), '2');
    p.key(p.wireButton(2), '4');
    expect(p.network()).toBe('1-3 2-4');
  });

  it('a digit with the focus elsewhere, with Ctrl, Cmd or Alt, or above the wire count adds nothing', async () => {
    const p = await openPage('#/hole/3');
    const board = p.$('.board');
    for (const el of [p.holeButton(2), p.button('Undo')!, document.body]) {
      p.key(el, '1');
      p.key(el, '3');
    }
    p.key(board, '1', { ctrlKey: true });
    p.key(board, '1', { metaKey: true });
    p.key(board, '1', { altKey: true });
    p.key(board, '5');
    p.key(board, '9');
    p.key(board, 'a');
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);
    expect(p.strokes()).toBe(0);
    // The hole is still on hole 3: none of those keys changed hole.
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
  });

  it('Ctrl+Z typed in a text field is left to the field', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const input = document.createElement('input');
    document.body.append(input);
    p.key(input, 'z', { ctrlKey: true });
    expect(p.network()).toBe('1-2');
  });
});

describe('Undo and Clear buttons (AC-6, S3-1)', () => {
  it('are disabled until there is something to undo or clear; Undo after Clear puts the network back', async () => {
    const p = await openPage('#/hole/3');
    const undo = p.button('Undo')!;
    const clear = p.button('Clear')!;
    expect(undo.disabled).toBe(true);
    expect(clear.disabled).toBe(true);
    addAll(p, '12 34');
    expect(undo.disabled).toBe(false);
    expect(clear.disabled).toBe(false);
    undo.click();
    expect(p.network()).toBe('1-2');
    addAll(p, '34');
    clear.click();
    expect(p.network()).toBe('');
    expect(clear.disabled).toBe(true);
    expect(undo.disabled).toBe(false);
    undo.click();
    expect(p.network()).toBe('1-2 3-4');
  });
});

describe('solving hole 3 (AC-7, AC-8)', () => {
  it('the count goes 11, 10, 9, 7, 4; then the board turns solved and says "Sorted in 5 strokes. Par."', async () => {
    const p = await openPage('#/hole/3');
    const lines = [p.text('.failing')];
    for (const [a, b] of pairs(FIXTURES[4])) {
      expect(p.$('.board').classList.contains('solved')).toBe(false);
      p.wireButton(a + 1).click();
      p.wireButton(b + 1).click();
      lines.push(p.text('.failing'));
    }
    expect(lines.slice(0, 5)).toEqual([11, 10, 9, 7, 4].map((k) => `${k} of 16 inputs of 0s and 1s come out wrong`));
    expect(p.$('.board').classList.contains('solved')).toBe(true);
    expect(p.$('svg').classList.contains('solved')).toBe(true);
    expect(p.text('.status')).toContain('Sorted in 5 strokes. Par.');
    expect(p.holeButton(3).getAttribute('aria-label')).toBe('Hole 3, 4 wires, solved');
    expect(p.holeButton(3).textContent).toContain('\u2713');
  });

  it('above par it says Bogey (+1), Double bogey (+2), then +3', async () => {
    const p = await openPage('#/hole/3');
    const words: string[] = [];
    for (const pad of ['12', '12 12', '12 12 12']) {
      p.button('Clear')!.click();
      addAll(p, `${pad} ${FIXTURES[4]}`);
      words.push(p.text('.solved-message'));
    }
    expect(words).toEqual(['Sorted in 6 strokes. Bogey (+1).', 'Sorted in 7 strokes. Double bogey (+2).', 'Sorted in 8 strokes. +3.']);
  });

  it('a hole that sorts adds nothing more and says so; "Next hole" opens the following hole, and hole 7 has none', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    p.wireButton(1).click();
    expect(p.text('.notice')).toBe('This hole sorts. Undo or Clear to keep playing.');
    expect(p.live()).toBe('This hole sorts. Undo or Clear to keep playing.');
    p.wireButton(2).click();
    p.key(p.$('.board'), '1');
    expect(p.strokes()).toBe(1);
    expect(p.$$('[aria-pressed="true"]')).toHaveLength(0);
    await p.click(p.button('Next hole')!);
    expect(p.text('h1')).toBe('Hole 2: 3 wires');
    expect(p.text('.notice')).toBe('');

    await p.go('#/hole/7');
    addAll(p, FIXTURES[8]);
    expect(p.text('.solved-message')).toBe('Sorted in 19 strokes. Par.');
    expect(p.button('Next hole')).toBeUndefined();
  });
});

describe('the limit (AC-9)', () => {
  it('with 40 comparators on a hole that does not sort, another adds nothing and says why', async () => {
    const p = await openPage('#/hole/7');
    for (let i = 0; i < 40; i++) addAll(p, '12');
    expect(p.strokes()).toBe(40);
    p.wireButton(3).click();
    p.wireButton(4).click();
    expect(p.strokes()).toBe(40);
    expect(p.text('.notice')).toBe('40 comparators is the limit on a hole. Undo or Clear.');
  });
});

describe('holes and routes (AC-10)', () => {
  it('each hole keeps its network when switching with the hole buttons; #/hole/4 opens hole 4', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    await p.click(p.holeButton(5));
    expect(window.location.hash).toBe('#/hole/5');
    addAll(p, '16');
    await p.click(p.holeButton(3));
    expect(p.network()).toBe('1-2 3-4');
    await p.click(p.holeButton(5));
    expect(p.network()).toBe('1-6');
    await p.go('#/hole/4');
    expect(p.text('h1')).toBe('Hole 4: 5 wires');
    expect(p.$$('.wire-buttons button')).toHaveLength(5);
    // #/ opens the hole last played.
    await p.go('#/');
    expect(p.text('h1')).toBe('Hole 4: 5 wires');
  });

  it('#/hole/9 and an unknown route say "There is no such page." with a link to the course', async () => {
    for (const hash of ['#/hole/9', '#/card', '#/what']) {
      const p = await openPage(hash);
      expect(p.text('h1')).toBe('There is no such page.');
      const link = p.$<HTMLAnchorElement>('a');
      expect(link.getAttribute('href')).toBe('#/');
      expect(link.textContent).toBe('Go to the course');
      await p.go('#/hole/2');
      expect(p.text('h1')).toBe('Hole 2: 3 wires');
    }
  });
});

describe('the traced input on the board (AC-11, AC-13)', () => {
  const inputs = (p: Page) => p.$$('[data-input]').map((t) => t.textContent).join(' ');
  const outputs = (p: Page) => p.$$('[data-output]').map((t) => t.textContent).join(' ');

  it('hole 3 from empty: 0 0 1 0; after 1-2, 1 0 0 0 comes out 0 1 0 0 with 1-2 swapped; after four, 0 1 1 0 comes out 0 1 0 1', async () => {
    const p = await openPage('#/hole/3');
    expect(inputs(p)).toBe('0 0 1 0');
    expect(p.text('.status')).toBe('One of them: 0 0 1 0 comes out 0 0 1 0.');
    addAll(p, '12');
    expect(inputs(p)).toBe('1 0 0 0');
    expect(outputs(p)).toBe('0 1 0 0');
    expect(p.$('[data-comparator="1-2"]').classList.contains('swapped')).toBe(true);
    expect(p.$$('[data-comparator="1-2"] .swap-mark')).toHaveLength(1);
    expect(p.text('.status')).toBe('One of them: 1 0 0 0 comes out 0 1 0 0.');
    addAll(p, '34 13 24');
    expect(inputs(p)).toBe('0 1 1 0');
    expect(outputs(p)).toBe('0 1 0 1');
    expect(p.text('.status')).toBe('One of them: 0 1 1 0 comes out 0 1 0 1.');
    expect(p.$$('.swapped').map((g) => g.getAttribute('data-comparator'))).toEqual(['3-4']);
  });

  it('a 1 is drawn thicker than a 0, each misplaced output is circled and labelled "unsorted", and nothing is told by colour alone', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const width = (cls: string) => p.$$(`.trace.${cls}`).map((l) => Number(l.getAttribute('stroke-width')));
    expect(Math.min(...width('one'))).toBeGreaterThan(Math.max(...width('zero')));
    // Outputs 0 1 0 0: wire 2 (a 1 above 0s) and wire 4 (a 0 below a 1) are in the wrong place.
    const circles = p.$$('.misplaced').map((c) => Number(c.getAttribute('cy')));
    const outY = p.$$('[data-output]').map((t) => Number(t.getAttribute('y')) - 6);
    expect(circles).toEqual([outY[1], outY[3]]);
    expect(p.$$('.unsorted-label').map((t) => t.textContent)).toEqual(['unsorted', 'unsorted']);
    // Every drawn colour comes from a class: the drawing writes no fill or stroke colour of its own.
    for (const el of p.$$('svg *')) {
      expect(el.hasAttribute('fill') || el.hasAttribute('stroke') || el.hasAttribute('style') || el.hasAttribute('opacity')).toBe(false);
    }
  });

  it('a sorted hole draws no 0-1 trace and no circle (its real numbers instead, AC-19)', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    expect(p.$$('.trace.one, .trace.zero, .misplaced, .unsorted-label')).toHaveLength(0);
    expect(p.$$('.trace.number').length).toBeGreaterThan(0);
  });
});

describe('the board box', () => {
  it('names the hole and its wire count, and draws the chosen wire', async () => {
    const p = await openPage('#/hole/3');
    expect(p.$('.board').getAttribute('aria-label')).toBe('Board: hole 3, 4 wires');
    p.wireButton(2).click();
    expect(p.$('.chosen-dot').getAttribute('data-chosen')).toBe('2');
    expect(p.text('.hint')).toContain('Wire 2 chosen');
  });

  it('redraws on a resize', async () => {
    const p = await openPage('#/hole/3');
    window.dispatchEvent(new Event('resize'));
    expect(p.$$('.wire')).toHaveLength(4);
  });
});
