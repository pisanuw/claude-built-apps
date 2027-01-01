// AC-2: the 12 font files, unchanged from the sketch, with both licences; and the loader's "Try again".
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACES, FontLoader, browserFontHost, type FaceSpec, type FontFaceLike } from '../src/fonts';

const manifest = JSON.parse(readFileSync('test/fixtures/fonts.json', 'utf8')) as { faces: (FaceSpec & { sha256: string })[] };

describe('the fonts', () => {
  it('are the 12 faces of the sketch, in its order, with its descriptors', () => {
    expect(FACES).toHaveLength(12);
    expect(FACES.map(({ family, weight, style, unicodeRange, file }) => ({ family, weight, style, unicodeRange, file }))).toEqual(
      manifest.faces.map(({ family, weight, style, unicodeRange, file }) => ({ family, weight, style, unicodeRange, file })),
    );
  });

  it('are shipped byte for byte as decoded from the sketch page', () => {
    for (const f of manifest.faces) {
      expect(createHash('sha256').update(readFileSync(`public/fonts/${f.file}`)).digest('hex'), f.file).toBe(f.sha256);
    }
  });

  it('come with both SIL Open Font License texts, which reserve no font name', () => {
    for (const [file, holder] of [
      ['OFL-SchibstedGrotesk.txt', 'Schibsted-Grotesk Project Authors'],
      ['OFL-Newsreader.txt', 'Newsreader Project Authors'],
    ]) {
      const t = readFileSync(`public/fonts/${file}`, 'utf8');
      expect(t).toContain('SIL OPEN FONT LICENSE Version 1.1');
      expect(t).toContain(holder);
      expect(t.split('\n')[0]).not.toMatch(/Reserved Font Name/i);
    }
    expect(readFileSync('public/fonts/FONTS.txt', 'utf8')).toContain('Modified Version');
  });
});

class Face implements FontFaceLike {
  constructor(
    public spec: FaceSpec,
    public url: string,
    private ok: boolean,
  ) {}
  load(): Promise<unknown> {
    return this.ok ? Promise.resolve(this) : Promise.reject(new Error('network'));
  }
}

describe('the font loader', () => {
  it('loads all 12 from the base address and says so', async () => {
    const added: Face[] = [];
    const loader = new FontLoader<Face>({ make: (s, u) => new Face(s, u, true), add: (f) => added.push(f), remove: () => {} }, '/fonts/');
    expect(await loader.load()).toBe(true);
    expect(added.map((f) => f.url)).toEqual(FACES.map((f) => '/fonts/' + f.file));
  });

  it('reports a failure, and makes only the failed faces again on the next try', async () => {
    let failing = new Set(['cf-600-italic-latin.woff2']);
    const made: string[] = [];
    const removed: string[] = [];
    const loader = new FontLoader<Face>(
      {
        make: (s, u) => (made.push(s.file), new Face(s, u, !failing.has(s.file))),
        add: () => {},
        remove: (f) => void removed.push(f.spec.file),
      },
      '',
    );
    expect(await loader.load()).toBe(false);
    failing = new Set();
    made.length = 0;
    expect(await loader.load()).toBe(true);
    expect(made).toEqual(['cf-600-italic-latin.woff2']);
    expect(removed).toEqual(['cf-600-italic-latin.woff2']);
  });

  it('uses FontFace objects in document.fonts in a browser', () => {
    const made: unknown[][] = [];
    const set = new Set<unknown>();
    (globalThis as { FontFace?: unknown }).FontFace = class {
      constructor(...a: unknown[]) {
        made.push(a);
      }
    };
    const host = browserFontHost({ fonts: { add: (f: unknown) => set.add(f), delete: (f: unknown) => set.delete(f) } } as unknown as Document);
    const f = host.make(FACES[6], '/fonts/x.woff2');
    host.add(f);
    expect(set.size).toBe(1);
    host.remove(f);
    expect(set.size).toBe(0);
    expect(made[0]).toEqual(['CF', 'url(/fonts/x.woff2) format("woff2")', { weight: '400', style: 'italic', unicodeRange: FACES[6].unicodeRange }]);
  });
});
