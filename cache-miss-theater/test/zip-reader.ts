import { crc32 as nodeCrc32 } from 'node:zlib';
import { expect } from 'vitest';

/** An independent reader: end of central directory, central directory, then each local header. */
export function readZip(buf: Uint8Array): { name: string; text: string; crc: number; date: number }[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const eocd = buf.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  const cdSize = v.getUint32(eocd + 12, true);
  const cdStart = v.getUint32(eocd + 16, true);
  expect(cdStart + cdSize).toBe(eocd);
  const dec = new TextDecoder('utf-8', { fatal: true });
  const out = [];
  let p = cdStart;
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    expect(method).toBe(0);
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    const lNameLen = v.getUint16(local + 26, true);
    const lExtra = v.getUint16(local + 28, true);
    expect(dec.decode(buf.subarray(local + 30, local + 30 + lNameLen))).toBe(name);
    expect(v.getUint32(local + 14, true)).toBe(crc);
    const data = buf.subarray(local + 30 + lNameLen + lExtra, local + 30 + lNameLen + lExtra + size);
    expect(nodeCrc32(data)).toBe(crc);
    out.push({ name, text: new TextDecoder().decode(data), crc, date: v.getUint16(p + 14, true) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  expect(p).toBe(eocd);
  return out;
}
