import { describe, expect, it } from 'vitest';
import { crc32, zip } from '../src/core/zip';
import { readZip } from './zip-reader';

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes stored entries that an independent reader gets back', () => {
    const buf = zip(
      [
        { name: 'a.txt', data: 'hello' },
        { name: 'dir/ünï.xml', data: '<x>π</x>' },
        { name: 'bytes.bin', data: new Uint8Array([0, 255, 7]) },
      ],
      new Date(Date.UTC(2026, 11, 10, 9, 30, 4)),
    );
    const files = readZip(buf);
    expect(files.map((f) => f.name)).toEqual(['a.txt', 'dir/ünï.xml', 'bytes.bin']);
    expect(files[0]?.text).toBe('hello');
    expect(files[1]?.text).toBe('<x>π</x>');
    // MS-DOS date: (2026 - 1980) << 9 | 12 << 5 | 10
    expect(files[0]?.date).toBe((46 << 9) | (12 << 5) | 10);
  });

  it('writes an empty archive', () => {
    expect(readZip(zip([]))).toEqual([]);
  });
});
