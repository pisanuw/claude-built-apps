/**
 * The answer hash of SPEC section 4: hex(sha256(salt || '|' || stage || '|' || normalise(answer))), the salt being
 * 16 random bytes as hex, one per pool row. `record_answer` computes the same in SQL (AC-10 checks they agree).
 */
import { normalise } from './normalise';

export type Digest = (data: Uint8Array) => Promise<ArrayBuffer>;

const subtleDigest: Digest = (data) => crypto.subtle.digest('SHA-256', data as BufferSource);

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(text: string, digest: Digest = subtleDigest): Promise<string> {
  return toHex(new Uint8Array(await digest(new TextEncoder().encode(text))));
}

export function answerHash(salt: string, stage: number, answer: string, digest: Digest = subtleDigest): Promise<string> {
  return sha256Hex(`${salt}|${stage}|${normalise(answer)}`, digest);
}

/** A random 16-byte salt as 32 lower-case hex characters. */
export function newSalt(random: (a: Uint8Array) => Uint8Array = (a) => crypto.getRandomValues(a)): string {
  return toHex(random(new Uint8Array(16)));
}
