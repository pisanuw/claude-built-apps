// The 12 font files the two Claude looks draw with, decoded from the sketch and served from the app's own origin
// (AC-2). The sketch loads all of them before it draws again; so does the app. A face that fails is made again on
// "Try again" (a FontFace that failed once stays failed).

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122';
const LATIN_EXT = 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+1EF2-1EFF';

export interface FaceSpec {
  family: 'CS' | 'CF';
  weight: '400' | '600';
  style: 'normal' | 'italic';
  unicodeRange: string;
  file: string;
}

function faces(): FaceSpec[] {
  const out: FaceSpec[] = [];
  const add = (family: FaceSpec['family'], weight: FaceSpec['weight'], style: FaceSpec['style']) => {
    for (const [part, unicodeRange] of [
      ['latin', LATIN],
      ['latin-ext', LATIN_EXT],
    ] as const) {
      out.push({ family, weight, style, unicodeRange, file: `${family.toLowerCase()}-${weight}-${style}-${part}.woff2` });
    }
  };
  add('CS', '400', 'normal');
  add('CS', '600', 'normal');
  for (const w of ['400', '600'] as const) for (const s of ['normal', 'italic'] as const) add('CF', w, s);
  return out;
}

/** The sketch's order: CS 400, CS 600, then CF 400, 400 italic, 600, 600 italic; each Latin, then Latin Extended. */
export const FACES: readonly FaceSpec[] = faces();

export interface FontFaceLike {
  load(): Promise<unknown>;
}

export interface FontHost<F extends FontFaceLike = FontFaceLike> {
  make(spec: FaceSpec, url: string): F;
  add(face: F): void;
  remove(face: F): void;
}

/** The browser's own: FontFace objects in `document.fonts`. */
export function browserFontHost(doc: Document): FontHost<FontFace> {
  return {
    make: (s, url) => new FontFace(s.family, `url(${url}) format("woff2")`, { weight: s.weight, style: s.style, unicodeRange: s.unicodeRange }),
    add: (f) => doc.fonts.add(f),
    remove: (f) => doc.fonts.delete(f),
  };
}

export class FontLoader<F extends FontFaceLike = FontFaceLike> {
  private readonly loaded = new Set<FaceSpec>();
  private readonly current = new Map<FaceSpec, F>();

  constructor(
    private readonly host: FontHost<F>,
    private readonly base: string,
  ) {}

  /** Loads every face not yet loaded (making failed ones again). Resolves true when all 12 are loaded. */
  async load(): Promise<boolean> {
    const todo = FACES.filter((s) => !this.loaded.has(s));
    const results = await Promise.allSettled(
      todo.map((s) => {
        const old = this.current.get(s);
        if (old) this.host.remove(old);
        const face = this.host.make(s, this.base + s.file);
        this.current.set(s, face);
        this.host.add(face);
        return face.load().then(() => this.loaded.add(s));
      }),
    );
    return results.every((r) => r.status === 'fulfilled');
  }
}
