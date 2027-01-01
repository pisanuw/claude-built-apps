// A recording stand-in for the 2D canvas context (SPEC section 9: "a recording fake context in vitest; pixels in
// Playwright"). Text is measured as half the font size per code point, so layouts are predictable.

export interface Call {
  op: string;
  args: unknown[];
  font?: string;
  fill?: unknown;
}

export class FakePath2D {
  constructor(public d: string) {}
}

/** Installs Path2D for node tests (the renderer builds icons from SVG path strings). */
export function installPath2D(): void {
  (globalThis as { Path2D?: unknown }).Path2D ??= FakePath2D;
}

export class FakeContext {
  calls: Call[] = [];
  font = '10px sans-serif';
  letterSpacing = '0px';
  fillStyle: unknown = '#000';
  strokeStyle: unknown = '#000';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  textAlign = 'start';
  textBaseline = 'alphabetic';
  globalAlpha = 1;
  shadowColor = 'transparent';
  shadowBlur = 0;
  shadowOffsetY = 0;

  private rec(op: string, args: unknown[]): void {
    this.calls.push({ op, args, font: this.font, fill: this.fillStyle });
  }

  measureText(s: string): { width: number } {
    const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 10);
    return { width: [...s].length * size * 0.5 };
  }
  fillText(...a: unknown[]): void {
    this.rec('fillText', a);
  }
  createLinearGradient(...a: unknown[]): { stops: unknown[]; addColorStop(o: number, c: string): void } {
    this.rec('createLinearGradient', a);
    const stops: unknown[] = [];
    return { stops, addColorStop: (o, c) => void stops.push([o, c]) };
  }
  // Everything else is recorded only.
  beginPath(...a: unknown[]): void { this.rec('beginPath', a); }
  closePath(...a: unknown[]): void { this.rec('closePath', a); }
  roundRect(...a: unknown[]): void { this.rec('roundRect', a); }
  rect(...a: unknown[]): void { this.rec('rect', a); }
  arc(...a: unknown[]): void { this.rec('arc', a); }
  ellipse(...a: unknown[]): void { this.rec('ellipse', a); }
  moveTo(...a: unknown[]): void { this.rec('moveTo', a); }
  lineTo(...a: unknown[]): void { this.rec('lineTo', a); }
  bezierCurveTo(...a: unknown[]): void { this.rec('bezierCurveTo', a); }
  fill(...a: unknown[]): void { this.rec('fill', a); }
  stroke(...a: unknown[]): void { this.rec('stroke', a); }
  clip(...a: unknown[]): void { this.rec('clip', a); }
  fillRect(...a: unknown[]): void { this.rec('fillRect', a); }
  save(...a: unknown[]): void { this.rec('save', a); }
  restore(...a: unknown[]): void { this.rec('restore', a); }
  translate(...a: unknown[]): void { this.rec('translate', a); }
  scale(...a: unknown[]): void { this.rec('scale', a); }
  rotate(...a: unknown[]): void { this.rec('rotate', a); }
  drawImage(...a: unknown[]): void { this.rec('drawImage', a); }
  imageSmoothingQuality = 'low';
  /** Set to make getImageData throw, as a tainted canvas does. */
  tainted = false;
  getImageData(...a: unknown[]): { data: Uint8ClampedArray } {
    this.rec('getImageData', a);
    if (this.tainted) throw new DOMException('The canvas has been tainted by cross-origin data.', 'SecurityError');
    return { data: new Uint8ClampedArray(4) };
  }

  /** The strings drawn with fillText, in order. */
  texts(): string[] {
    return this.calls.filter((c) => c.op == 'fillText').map((c) => String(c.args[0]));
  }
}

/** A canvas whose size changes are recorded. */
export class FakeCanvas {
  ctx = new FakeContext();
  sizes: [number, number][] = [];
  private w = 300;
  private h = 150;
  dataUrl: string | (() => string) = 'data:image/png;base64,';
  get width(): number {
    return this.w;
  }
  set width(v: number) {
    this.w = v;
    this.ctx.calls = [];
    this.sizes.push([this.w, this.h]);
  }
  get height(): number {
    return this.h;
  }
  set height(v: number) {
    this.h = v;
    this.sizes.push([this.w, this.h]);
  }
  getContext(): FakeContext {
    return this.ctx;
  }
  toDataURL(): string {
    return typeof this.dataUrl == 'function' ? this.dataUrl() : this.dataUrl;
  }
}

export const asCanvas = (c: FakeCanvas): HTMLCanvasElement => c as unknown as HTMLCanvasElement;
export const asCtx = (c: FakeContext): CanvasRenderingContext2D => c as unknown as CanvasRenderingContext2D;

/** A tiny valid PNG (1 by 1) with the given extra chunks before IEND, as a data address. CRCs are zero: no reader
 * here checks them. */
export function pngBytes(extra: string[] = []): Uint8Array {
  const chunk = (type: string, data: number[] = []): number[] => {
    const len = data.length;
    return [(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  };
  const bytes = [
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
    ...extra.flatMap((t) => chunk(t, [65, 66, 67])),
    ...chunk('IDAT', [1, 2, 3]),
    ...chunk('IEND'),
  ];
  return new Uint8Array(bytes);
}

export const dataUrlOf = (b: Uint8Array): string => 'data:image/png;base64,' + Buffer.from(b).toString('base64');
