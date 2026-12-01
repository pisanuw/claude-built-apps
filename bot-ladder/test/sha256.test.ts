/** The pure SHA-256 the replays use (AC-6) gives Node's answers, for ASCII, multi-byte text, a lone surrogate and long input. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256, utf8 } from '../src/core/sha256.ts';
import { rng } from './helpers.ts';

const node = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256', () => {
  it('matches node:crypto', () => {
    for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'héllo wörld €', '🙂 emoji 𝄞', 'x'.repeat(100_000)]) expect(sha256(s), s.slice(0, 10)).toBe(node(s));
  });
  it('matches node:crypto on 200 random strings', () => {
    const r = rng(42);
    for (let i = 0; i < 200; i++) {
      const s = Array.from({ length: Math.floor(r() * 300) }, () => String.fromCharCode(Math.floor(r() * 0x3000))).join('');
      expect(sha256(s)).toBe(node(s));
    }
  });
  it('encodes a lone surrogate as U+FFFD, as TextEncoder does', () => {
    expect([...utf8('\ud800x')]).toEqual([...new TextEncoder().encode('\ud800x')]);
    expect([...utf8('a\udc00')]).toEqual([...new TextEncoder().encode('a\udc00')]);
  });
});
