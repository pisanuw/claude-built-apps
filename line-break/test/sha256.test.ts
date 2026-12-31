import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/core/sha256';
import { seeded, intBetween } from './helpers/random';

const node = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256Hex', () => {
  it('matches the standard test vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('matches node:crypto on lengths around the block edges and on text that is not ASCII', () => {
    for (const len of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) expect(sha256Hex('x'.repeat(len))).toBe(node('x'.repeat(len)));
    expect(sha256Hex('Rumpelmayer’s “men” …')).toBe(node('Rumpelmayer’s “men” …'));
    const rnd = seeded(7);
    for (let i = 0; i < 50; i++) {
      const s = Array.from({ length: intBetween(rnd, 0, 300) }, () => String.fromCodePoint(intBetween(rnd, 32, 0x2fff))).join('');
      expect(sha256Hex(s)).toBe(node(s));
    }
  });
});
