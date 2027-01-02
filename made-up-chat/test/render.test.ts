// The ported renderer with a recording context: layouts, size rules (AC-11, AC-12), clamps (AC-8) and the text rules
// (AC-7). The pixels themselves are compared with the sketch in Playwright (AC-1).
import { beforeAll, describe, expect, it } from 'vitest';
import { applyExample, defaultChat, type Chat, type Kind, type Message } from '../src/chat';
import { CS, SF, clamp, cut, cutPoint, font, isApple, words, wrap, type G } from '../src/render/common';
import { layCode } from '../src/render/code';
import { D, doodles, place } from '../src/render/doodles';
import { drawPicture, MAX_H_2X, MAX_H_3X, MAX_PIXELS, plan, pixelSize } from '../src/render/picture';
import { layWeb } from '../src/render/web';
import { graphemes, layWa } from '../src/render/whatsapp';
import { FakeCanvas, FakeContext, asCanvas, asCtx, installPath2D } from './fake-canvas';

beforeAll(installPath2D);

const g = (apple = false): G & { fake: FakeContext } => {
  const fake = new FakeContext();
  return { x: asCtx(fake), apple, fake };
};
const msg = (kind: Kind, text: string, time = '9:41', reaction = ''): Message => ({ kind, text, time, reaction });
const chat = (over: Partial<Chat> = {}): Chat => ({ ...defaultChat(), ...over });
const drawn = (st: Chat) => {
  const c = new FakeCanvas();
  const p = drawPicture(asCanvas(c), st, false);
  return { c, p, texts: c.ctx.texts() };
};

describe('the shared helpers', () => {
  it('detects an Apple device as the sketch does', () => {
    expect(isApple({ platform: 'MacIntel', userAgent: '' })).toBe(true);
    expect(isApple({ platform: '', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)' })).toBe(true);
    expect(isApple({ platform: 'Linux x86_64', userAgent: 'X11' })).toBe(false);
  });

  it('corrects the system font\'s spacing off Apple devices only', () => {
    const a = g();
    font(a, 17, 600);
    expect(a.fake.font).toBe(`600 17px ${SF}`);
    expect(a.fake.letterSpacing).toBe('-0.43px');
    font(a, 12);
    expect(a.fake.letterSpacing).toBe('-0.1px');
    font(a, 17, 400, CS);
    expect(a.fake.letterSpacing).toBe('0px');
    const b = g(true);
    font(b, 17);
    expect(b.fake.letterSpacing).toBe('0px');
  });

  it('wraps at the width, breaks a word longer than a line, and keeps paragraphs', () => {
    const a = g();
    // 17px: each code point is 8.5 wide; 100 wide holds 11 code points.
    const L = wrap(a, 'aaaa bbbb cccc\n\nz' + 'x'.repeat(30), 100, [17, CS]);
    expect(L.map((l) => l.runs.map((r) => r[0]).join(''))).toEqual(['aaaa bbbb', 'cccc', '', 'zxxxxxxxxxx', 'xxxxxxxxxxx', 'xxxxxxxxx']);
    expect(L[0].w).toBe(9 * 8.5);
  });

  it('R1.1-6: cuts words as the sketch\'s lookbehind split does', () => {
    const chars = ['a', 'b', ' ', '\t', '\u00a0', '\u2003', 'é', '😀', '\n'];
    let seed = 11;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 20000; i++) {
      let t = '';
      for (let j = 0, n = 1 + Math.floor(rand() * 8); j < n; j++) t += chars[Math.floor(rand() * chars.length)];
      expect(words(t), JSON.stringify(t)).toEqual(t.split(new RegExp('(?<=\\s)')));
    }
  });

  // The sketch's rule: count down from the whole word until a prefix fits, or stop at 1.
  const countDown = (len: number, fits: (n: number) => boolean) => {
    let n = len;
    while (n > 1 && !fits(n)) n--;
    return n;
  };

  it('R1.1-2: finds the same cut as the sketch\'s count-down where widths only grow (plain letters)', () => {
    for (let len = 1; len < 60; len++) {
      const gr = [...'x'.repeat(len)];
      for (let cap = 0; cap <= len + 1; cap++) expect(cutPoint(gr, (n) => n <= cap)).toBe(countDown(len, (n) => n <= cap));
    }
  });

  it('R1.2-1: finds the same cut as the sketch\'s count-down inside runs of joined emoji, where widths shrink', () => {
    // A stand-in for how a browser draws them: a known joined sequence or flag as one emoji, a part of one as each of
    // its pieces ("👨‍👩" two, "👨‍👩‍👧" one), anything else one per grapheme.
    const KNOWN = new Set(['👨‍👩‍👧‍👦', '👨‍👩‍👧', '👩‍👩‍👦', '👨‍❤️‍👨', '🧑🏽‍💻', '🏳️‍🌈', '🇳🇿', '🇨🇦']);
    const drawn = (t: string) =>
      [...new Intl.Segmenter().segment(t)].reduce(
        (w, { segment }) => w + (KNOWN.has(segment) ? 1 : segment.split('\u200d').filter((p) => p.replace(/\ufe0f/g, '')).length || 1),
        0,
      );
    expect(drawn('👨‍👩')).toBeGreaterThan(drawn('👨‍👩‍👧'));
    let shrinking = 0;
    for (const unit of ['👨‍👩‍👧‍👦', '👨‍👩‍👧', '👩‍👩‍👦', '👨‍❤️‍👨', '🧑🏽‍💻', '🏳️‍🌈', '🇳🇿🇨🇦']) {
      for (let reps = 1; reps <= 20; reps++) {
        for (const before of ['', 'a', 'ab']) {
          const gr = [...(before + unit.repeat(reps))];
          for (let cap = 0; cap <= reps + 3; cap++) {
            const fits = (n: number) => drawn(gr.slice(0, n).join('')) <= cap;
            const want = countDown(gr.length, fits);
            expect(cutPoint(gr, fits), `${before}${unit}x${reps} in ${cap}`).toBe(want);
            // Halving over code points, round 1's way, lands elsewhere for some of these.
            let lo = 1,
              hi = gr.length;
            while (lo < hi) {
              const mid = (lo + hi + 1) >> 1;
              if (fits(mid)) lo = mid;
              else hi = mid - 1;
            }
            if (lo !== want) shrinking++;
          }
        }
      }
    }
    expect(shrinking).toBeGreaterThan(0);
  });

  it('R1.1-2: a 2,000-character word takes a few thousand measurements, not hundreds of thousands, and wraps as before', () => {
    const a = g();
    let calls = 0;
    const measure = a.fake.measureText.bind(a.fake);
    a.fake.measureText = (t: string) => (calls++, measure(t));
    const L = wrap(a, 'x'.repeat(2000), 280, [17, CS]);
    expect(calls).toBeLessThan(6000);
    // 280 wide at 8.5 a character holds 32; 2000 = 62 lines of 32 and one of 16.
    expect(L.map((l) => l.runs[0][0].length)).toEqual([...Array(62).fill(32), 16]);
  });

  it('R1.3-1: finds the same cut as the count-down for long words too, at every cap (the search gallops, then halves)', () => {
    for (const len of [61, 100, 257, 1000]) {
      const gr = [...'x'.repeat(len)];
      for (let cap = 0; cap <= len + 1; cap += cap < 70 ? 1 : 7) expect(cutPoint(gr, (n) => n <= cap), `${len} in ${cap}`).toBe(countDown(len, (n) => n <= cap));
    }
  });

  it('R1.3-1: a chat of long words reads each grapheme boundary a bounded number of times, not the rest of the word at every cut', () => {
    const Real = Intl.Segmenter;
    let segments = 0;
    class Counting extends Real {
      override segment(input: string): Intl.Segments {
        const inner = super.segment(input);
        return {
          containing: (i?: number) => inner.containing(i),
          [Symbol.iterator]: () => {
            const it = inner[Symbol.iterator]();
            return { next: () => {
              const r = it.next();
              if (!r.done) segments++;
              return r;
            }, [Symbol.iterator]() { return this; } } as IterableIterator<Intl.SegmentData>;
          },
        } as Intl.Segments;
      }
    }
    const intl = Intl as { Segmenter: typeof Intl.Segmenter };
    intl.Segmenter = Counting;
    try {
      const a = g();
      let measured = 0;
      const measure = a.fake.measureText.bind(a.fake);
      a.fake.measureText = (t: string) => (measured++, measure(t));
      const text = ['x'.repeat(2000), '😂'.repeat(500), '👨‍👩‍👧‍👦'.repeat(150), 'W'.repeat(1500)].join(' ');
      const L = wrap(a, text, 280, [17, CS]);
      const graphemes = [...new Real().segment(text)].length;
      // Each cut reads at most about twice the graphemes that fit on a line, and the next two: under three times the
      // text in all. Re-segmenting the rest of the word at every cut read about 60,000 for the first word alone.
      expect(segments).toBeLessThan(3 * graphemes);
      expect(measured).toBeLessThan(12_000);
      expect(L.length).toBeGreaterThan(100);
    } finally {
      intl.Segmenter = Real;
    }
  });

  it('draws **bold** and *italic* as runs of their own, only where asked (AC-7)', () => {
    const a = g();
    const rich = wrap(a, 'a **b** *c* ***d***', 1000, [17, CS], true);
    expect(rich[0].runs).toEqual([
      ['a ', 0],
      ['b', 1],
      [' ', 0],
      ['c', 2],
      [' ', 0],
      ['d', 3],
    ]);
    const plain = wrap(a, 'a **b**', 1000, [17, CS]);
    expect(plain[0].runs).toEqual([['a **b**', 0]]);
  });

  it('cuts a text that is too wide with an ellipsis', () => {
    const a = g();
    font(a, 10);
    expect(cut(a, 'short', 100)).toBe('short');
    expect(cut(a, 'a long title here', 40)).toBe('a long…');
  });

  it('clamps a number field as drawn (AC-8)', () => {
    expect(clamp(150, 0, 100)).toBe(100);
    expect(clamp(-3, 0, 100)).toBe(0);
    expect(clamp(Number.NaN, 0, 4)).toBe(0);
    expect(clamp(27.5, 0, 100)).toBe(27.5);
  });
});

describe('the layouts', () => {
  it('Code tab: leaves out date lines and marks the answer before the next question', () => {
    const st = chat({ skin: 'code', m: [msg('me', 'Q'), msg('day', 'Today'), msg('step', 'Ran it'), msg('them', 'A'), msg('them', 'B'), msg('me', 'Q2'), msg('them', 'C')] });
    const lay = layCode(g(), st);
    expect(lay.o.map((q) => q.k)).toEqual(['me', 'step', 'them', 'them', 'me', 'them']);
    expect(lay.o.filter((q) => q.k == 'them').map((q) => (q.k == 'them' ? q.act : null))).toEqual([false, true, true]);
  });

  it('browser look: leaves out date lines, makes bullets of "- " lines and marks the last answer', () => {
    const st = chat({ m: [msg('step', 'Thinking'), msg('me', 'Q'), msg('day', 'x'), msg('them', 'Intro\n- one\n- two'), msg('me', 'Q2'), msg('me', 'Q3'), msg('step', 's'), msg('them', 'End')] });
    const lay = layWeb(g(), st);
    expect(lay.o.map((q) => q.k)).toEqual(['step', 'me', 'them', 'me', 'me', 'step', 'them']);
    const first = lay.o[2];
    expect(first.k == 'them' && first.B.map((b) => b.li)).toEqual([false, true, true]);
    expect(lay.o.filter((q) => q.k == 'them').map((q) => q.k == 'them' && q.last)).toEqual([false, true]);
  });

  it('WhatsApp: leaves out steps, shows the time and a reaction, and puts the tail on the last of a run', () => {
    const st = chat({
      skin: 'whatsapp',
      m: [msg('day', 'Today'), msg('them', 'Hi', '6:02 PM'), msg('them', 'There', '6:03 PM', '😂'), msg('step', 'hidden'), msg('me', 'x'.repeat(40), '6:04 PM'), msg('day', 'Later')],
    });
    const lay = layWa(g(), st);
    expect(lay.o.map((q) => q.k)).toEqual(['day', 'them', 'them', 'me', 'day']);
    const bubbles = lay.o.flatMap((q) => (q.k == 'day' ? [] : [q]));
    expect(bubbles.map((q) => q.last)).toEqual([false, true, true]);
    expect(bubbles.map((q) => q.t)).toEqual(['6:02\u2009PM', '6:03\u2009PM', '6:04\u2009PM']);
    expect(bubbles.map((q) => q.rx)).toEqual(['', '😂', '']);
  });

  it('counts emoji in a reaction by what is seen, not by code units', () => {
    expect(graphemes('❤️')).toBe(1);
    expect(graphemes('👍🔥')).toBe(2);
    expect(graphemes('👨‍👩‍👧')).toBe(1);
  });
});

describe('the picture', () => {
  it('draws each look in dark and light, with its own words', () => {
    for (const skin of ['web', 'code', 'whatsapp'] as const) {
      for (const dark of [true, false]) {
        const st = chat({ skin, dark, title: 'T', m: [msg('me', 'Hello https://example.com'), msg('them', 'World'), msg('step', 'S'), msg('day', 'D')] });
        const { texts } = drawn(st);
        expect(texts).toContain('Made-up chat');
        expect(texts).toContain('9:41');
        if (skin == 'web') expect(texts).toEqual(expect.arrayContaining(['claude.ai', 'Reply', 'Share', 'S', 'World']));
        if (skin == 'code') expect(texts).toEqual(expect.arrayContaining(['Type / for commands', 'S', '27']));
        if (skin == 'whatsapp') expect(texts).toEqual(expect.arrayContaining(['Mum', 'online', 'D', 'https://example.com']));
        if (skin == 'whatsapp') expect(texts).not.toContain('S');
        if (skin != 'whatsapp') expect(texts).not.toContain('D');
      }
    }
  });

  it('AC-11: a screen-size picture is 1179 by 2634 pixels with the line and 1179 by 2556 without', () => {
    const st = chat();
    applyExample(st, 'Laptop');
    expect(drawn(st).c.sizes.at(-1)).toEqual([1179, 2634]);
    expect(drawn({ ...st, mark: false }).c.sizes.at(-1)).toEqual([1179, 2556]);
  });

  it('draws the "Made-up chat" line only when it is on', () => {
    const st = chat();
    expect(drawn(st).texts).toContain('Made-up chat');
    expect(drawn({ ...st, mark: false }).texts).not.toContain('Made-up chat');
  });

  const long = (n: number, words = 30): Message[] =>
    Array.from({ length: n }, (_, i) => msg(i % 2 ? 'them' : 'me', Array.from({ length: words }, (_, j) => `word${j}`).join(' ')));

  it('AC-12: the whole chat is as tall as it needs, and at least the screen', () => {
    const short = plan(g(), chat({ full: true, m: [msg('me', 'hi')] }));
    expect(short.H).toBe(852);
    const mid = plan(g(), chat({ full: true, m: long(20) }));
    expect(mid.H).toBeGreaterThan(852);
    expect(mid.H + mid.M).toBeLessThanOrEqual(MAX_H_3X);
    expect(mid.scale).toBe(3);
  });

  it('AC-12: above 4,743 points the picture is 786 pixels wide; above 10,672 it is too long', () => {
    for (const skin of ['web', 'code', 'whatsapp'] as const) {
      const sizes: [number, number][] = [];
      let sawTwo = false,
        sawLong = false;
      for (let n = 10; n <= 200; n += 10) {
        const p = plan(g(), chat({ skin, full: true, m: long(n) }));
        const s = pixelSize(p);
        sizes.push([s.width, s.height]);
        if (p.scale == 2) {
          sawTwo = true;
          expect(s.width).toBe(786);
          expect(p.H + p.M).toBeGreaterThan(MAX_H_3X);
        }
        if (p.tooLong) {
          sawLong = true;
          expect(p.H).toBe(852);
          expect(p.scale).toBe(3);
        }
      }
      expect(sawTwo && sawLong, skin).toBe(true);
      for (const [w, h] of sizes) expect(w * h).toBeLessThanOrEqual(MAX_PIXELS);
    }
  });

  it('AC-12: no size set on the way between pictures is over the limit, in either direction', () => {
    const c = new FakeCanvas();
    const tall = chat({ full: true, m: long(50) });
    drawPicture(asCanvas(c), tall, false);
    expect(c.width).toBe(786);
    drawPicture(asCanvas(c), chat({ m: [] }), false);
    drawPicture(asCanvas(c), tall, false);
    expect(c.sizes.length).toBeGreaterThan(6);
    for (const [w, h] of c.sizes) expect(w * h).toBeLessThanOrEqual(MAX_PIXELS);
  });

  it('AC-12: the limits are the largest that fit 16,777,216 pixels', () => {
    expect(1179 * MAX_H_3X * 3).toBeLessThanOrEqual(MAX_PIXELS);
    expect(1179 * (MAX_H_3X + 1) * 3).toBeGreaterThan(MAX_PIXELS);
    expect(786 * MAX_H_2X * 2).toBeLessThanOrEqual(MAX_PIXELS);
    expect(786 * (MAX_H_2X + 1) * 2).toBeGreaterThan(MAX_PIXELS);
  });

  it('AC-8: Open tabs, the ring, the signal bars and the battery are clamped as drawn', () => {
    const web = drawn(chat({ tabs: 250 })).texts;
    expect(web).toContain('100');
    expect(drawn(chat({ tabs: -4 })).texts).toContain('0');
    expect(drawn(chat({ skin: 'code', ring: 400 })).texts).toContain('100');
    const alphas = (sig: number) => {
      const c = new FakeCanvas();
      const seen: number[] = [];
      const ctx = c.ctx;
      const orig = ctx.roundRect.bind(ctx);
      ctx.roundRect = (...a: unknown[]) => {
        seen.push(ctx.globalAlpha);
        orig(...a);
      };
      drawPicture(asCanvas(c), chat({ sig, m: [] }), false);
      return seen.slice(0, 4);
    };
    expect(alphas(9)).toEqual([1, 1, 1, 1]);
    expect(alphas(2)).toEqual([1, 1, 0.25, 0.25]);
    expect(alphas(-1)).toEqual([0.25, 0.25, 0.25, 0.25]);
    const battery = (bat: number) => {
      const c = new FakeCanvas();
      drawPicture(asCanvas(c), chat({ bat, m: [] }), false);
      const r = c.ctx.calls.filter((k) => k.op == 'roundRect').find((k) => k.args[0] == 335.2);
      return r?.args[2];
    };
    expect(battery(500)).toBeCloseTo(20.8);
    expect(battery(0)).toBeCloseTo(20.8 * 0.06);
  });

  it('draws the chosen photo in the WhatsApp header, else the silhouette', () => {
    const photo = { width: 80, height: 40 } as unknown as CanvasImageSource & { width: number; height: number };
    const withPhoto = new FakeCanvas();
    drawPicture(asCanvas(withPhoto), chat({ skin: 'whatsapp', photo }), false);
    expect(withPhoto.ctx.calls.filter((c) => c.op == 'drawImage')).toHaveLength(1);
    const without = new FakeCanvas();
    drawPicture(asCanvas(without), chat({ skin: 'whatsapp' }), false);
    expect(without.ctx.calls.filter((c) => c.op == 'drawImage')).toHaveLength(0);
    expect(without.ctx.calls.some((c) => c.op == 'ellipse')).toBe(true);
  });

  it('draws the Silent and Location marks beside the clock, and the model name when given', () => {
    const count = (st: Chat) => {
      const c = new FakeCanvas();
      drawPicture(asCanvas(c), st, false);
      return c.ctx.calls.length;
    };
    const base = count(chat({ m: [] }));
    expect(count(chat({ m: [], icon: 'silent' }))).toBeGreaterThan(base);
    expect(count(chat({ m: [], icon: 'location' }))).toBeGreaterThan(base);
    expect(drawn(chat({ model: 'Model X' })).texts).toContain('Model X');
  });

  it('refuses a canvas without a 2D context', () => {
    const c = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() => drawPicture(c, chat(), false)).toThrow(/2D canvas/);
  });
});

describe('the WhatsApp doodles', () => {
  it('are placed the same way every time (seed 7), without overlaps', () => {
    const a = place(852),
      b = place(852);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(100);
    const big = a.filter((p) => p[3] >= 0);
    expect(big.map((p) => p[3])).toEqual(big.map((_, i) => i));
    for (let i = 0; i < 40; i++)
      for (let j = i + 1; j < 40; j++) expect((a[i][0] - a[j][0]) ** 2 + (a[i][1] - a[j][1]) ** 2).toBeGreaterThan((a[i][2] + a[j][2]) ** 2);
    expect(D).toHaveLength(24);
  });

  it('keep the placement for the last height and colour', () => {
    const one = g();
    doodles(one, 852, '#222222');
    const n = one.fake.calls.length;
    const two = g();
    doodles(two, 852, '#222222');
    expect(two.fake.calls.length).toBe(n);
    const three = g();
    doodles(three, 900, '#222222');
    expect(three.fake.calls.length).toBeGreaterThan(0);
  });
});
