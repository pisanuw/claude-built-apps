/** The line of play: stable ids, the twist message, the replay text (AC-14, AC-19 to AC-21). */
import { describe, expect, it } from 'vitest';
import { apply, increases, litMoves, size, START, WARM_UP, WAY } from '../src/engine/engine';
import { follow, Game, MAX_MOVES, readReplay, replayText, shareLink, startPosition, twistOpened } from '../src/ui/game';

describe('stable crossing ids (section 5.1)', () => {
  it('survivors keep theirs, new crossings get the next numbers', () => {
    const g = new Game();
    expect(g.current.drawn.ids).toEqual([...Array(11).keys()]);
    g.play('tr.2');
    expect(g.current.drawn.ids).toEqual([...Array(12).keys()]);
    g.play('sq');
    expect(g.current.drawn.ids).toEqual([...Array(12).keys()]);
    g.play('sk');
    const before = g.diagram;
    g.play('pk');
    // the two crossings of the pulled-apart region are gone; the others keep their ids
    expect(g.current.drawn.ids).toHaveLength(10);
    const gone = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter((id) => !g.current.drawn.ids.includes(id));
    expect(gone).toHaveLength(2);
    expect(size(before)).toBe(12);
    g.play('sk');
    g.play('so');
    g.play('u13');
    g.play('tm.1');
    // the new crossing gets 12, never a number used before
    expect(g.current.drawn.ids[g.current.drawn.ids.length - 1]).toBe(12);
  });

  it('follow() of a push adds two ids', () => {
    const push = increases(START, 13).find((m) => m.kind === 'R2+');
    if (!push) throw new Error('the start has pushes');
    const q = follow(startPosition(), push);
    expect(q.drawn.ids).toEqual([...Array(13).keys()]);
    expect(q.nextId).toBe(13);
  });
});

describe('a game', () => {
  it('reports moves, counts, peak and solved, and undoes, truncates and restarts', () => {
    const g = new Game();
    expect(g.undo()).toBe(false);
    for (const t of WAY.split('-')) expect(g.play(t).ok).toBe(true);
    expect(g.moves).toBe(18);
    expect(g.solved).toBe(true);
    expect(g.peak).toBe(12);
    expect(g.tokens.join('-')).toBe(WAY);
    expect(g.undo()).toBe(true);
    expect(g.solved).toBe(false);
    g.truncate(4);
    expect(g.counts).toEqual([11, 12, 12, 12, 10]);
    g.restart();
    expect(g.moves).toBe(0);
  });

  it('an illegal move changes nothing', () => {
    const g = new Game();
    const r = g.play('u0');
    expect(r.ok).toBe(false);
    expect(g.moves).toBe(0);
  });

  it('can start from the warm-up', () => {
    const g = new Game(WARM_UP);
    expect(size(g.diagram)).toBe(6);
  });
});

describe('twistOpened', () => {
  it('is true only when a lit move other than the new loop touches the new crossing', () => {
    const useful = apply(START, 'tr.2');
    const useless = apply(START, 't0.0');
    if (!useful.ok || !useless.ok) throw new Error('both are legal');
    expect(twistOpened(useful.diagram, 11)).toBe(true);
    expect(twistOpened(useless.diagram, 11)).toBe(false);
  });
});

describe('replay text', () => {
  it('writes and reads the version-1 text', () => {
    expect(replayText(['tr.2', 'sq'])).toBe('r=1:tr.2-sq');
    expect(shareLink('https://tangle-to-untie.hintwise.org', ['tr.2'])).toBe('https://tangle-to-untie.hintwise.org/#r=1:tr.2');
    expect(shareLink('x', Array(MAX_MOVES + 1).fill('t0.0'))).toBeNull();
    expect(shareLink('x', Array(MAX_MOVES).fill('t0.0'))).not.toBeNull();
    const g = readReplay(`#r=1:${WAY}`);
    expect(g !== null && g !== 'damaged' && g.moves).toBe(18);
    expect(readReplay('r=1:tr.2')).not.toBe('damaged');
    expect(readReplay('')).toBeNull();
    expect(readReplay('#w')).toBeNull();
    expect(readReplay('#r=1:tr%2E2')).not.toBe('damaged');
    expect(readReplay('#r=x:tr.2')).toBe('damaged');
  });
});

describe('a long replay link does the engine work only (R1.1-3)', () => {
  /** A legal line of `n` moves that climbs to 14 and stays between 12 and 14 with pushes and removals. */
  function longLine(n: number): string[] {
    const g = new Game();
    let i = 0;
    while (g.moves < n) {
      const d = g.diagram;
      const lit = litMoves(d);
      const adds = increases(d, 14);
      const pool = size(d) >= 13 && lit.length ? lit : adds.length ? adds : lit;
      const m = pool[(i++ * 7919) % pool.length];
      expect(g.play(m.token).ok).toBe(true);
      if (g.solved) g.undo();
    }
    return g.tokens;
  }

  it('reading 600 moves lays out no position; showing step k lays out 0 to k only', () => {
    const tokens = longLine(600);
    expect(Math.max(...(readReplay(`#r=1:${tokens.join('-')}`) as Game).counts)).toBeGreaterThanOrEqual(13);
    const g = readReplay(`#r=1:${tokens.join('-')}`) as Game;
    expect(g.moves).toBe(600);
    expect(g.line.filter((p) => p.isDrawn)).toHaveLength(0);
    void g.line[3].drawn;
    expect(g.line.map((p) => p.isDrawn).slice(0, 6)).toEqual([true, true, true, true, false, false]);
    expect(g.line.filter((p) => p.isDrawn)).toHaveLength(4);
  });

  it('a lazily laid out position is drawn as it would have been step by step', () => {
    const tokens = WAY.split('-');
    const lazy = readReplay(`#r=1:${WAY}`) as Game;
    const eager = new Game();
    for (const t of tokens) {
      eager.play(t);
      void eager.current.drawn;
    }
    expect(lazy.line[17].drawn.frame).toEqual(eager.line[17].drawn.frame);
    expect(lazy.line[9].drawn.layout?.points).toEqual(eager.line[9].drawn.layout?.points);
  });
});
