/**
 * The turning 3D view (AC-80, CR-1; AC-83, CR-4): the whole model, every
 * brick a box in its colour with outlines on brick edges and studs on top
 * faces, turning slowly about the vertical axis by itself. Dragging it (mouse
 * or touch) turns and tilts it; on the focused view Left and Right turn it
 * and Up and Down tilt it between level and straight down. "Pause" stops the
 * turning and becomes "Turn"; under `prefers-reduced-motion: reduce` it
 * starts paused. Its angle is in the canvas's `data-angle` (and its tilt in
 * `data-tilt`).
 *
 * It is a canvas renderer of its own (D-57): no library, so no host and no
 * new bytes on the home page. This module and `turn-scene.ts` are loaded on
 * demand, as a chunk of their own, when bricks are first shown (D-111, CR-4;
 * until milestone 7, when the "3D" tab opened); the empty home page never
 * requests them. The page puts the view's frame (`turn-frame.ts`) in place at once, at
 * its size, and this module takes it over when it arrives.
 */
import type { Brick } from '../core/tiling';
import { readThemeColours, type ThemeColours } from './layer-view';
import { camera, drawOrder, edgeSegments, faceCorners, faces, fitScale, paintOf, projectPoint, turnScene, type Camera, type Dims, type Scene, type Vec } from './turn-scene';
import { pauseWords, sizeCanvas, turnFrame, type TurnFrame } from './turn-frame';
import { keyIndex } from './keys';

export { HINT, PAUSE, TURN } from './turn-frame';
/** Degrees a second when it turns by itself: a whole turn in 30 seconds. */
export const SPEED = 12;
/** Degrees a key press turns or tilts it. */
export const KEY_TURN = 15;
export const KEY_TILT = 10;
/** Where it starts: from the south, a little above. */
export const START = { angle: 0, tilt: 30 } as const;

const COMPASS = ['south', 'south-west', 'west', 'north-west', 'north', 'north-east', 'east', 'south-east'] as const;

/** Where the viewer stands at an angle: at 0, the south; at 90, the west (the camera turns with the angle). */
export function seenFrom(angle: number): (typeof COMPASS)[number] {
  const a = (((angle % 360) + 360) % 360) + 22.5;
  return COMPASS[Math.floor(a / 45) % 8];
}

/** The angle kept from 0 to 360 (not rounded: the turning adds a small step each frame). */
export const wrap = (a: number): number => ((a % 360) + 360) % 360;

/** The angle as it is shown, from 0 to 360, to one decimal. */
export const normal = (a: number): number => (Math.round(wrap(a) * 10) / 10) % 360;

/** Paints the scene with the camera on a canvas of `width` by `height` pixels. */
export function paintTurn(ctx: CanvasRenderingContext2D, scene: Scene, cam: Camera, bg: string, width: number, height: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  const dims = scene.dims;
  const s = fitScale(dims, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const P = (v: Vec): [number, number] => {
    const [px, py] = projectPoint(cam, dims, v);
    return [cx + px * s, cy + py * s];
  };
  const lw = Math.max(1, Math.min(2.5, s * 0.08));
  // A stud's ring on a top face: the circle of radius 0.3 about the face's centre, as the camera sees it.
  const a = s * cam.right[0];
  const b = -s * cam.up[0];
  const c = s * cam.right[1];
  const d = -s * cam.up[1];
  for (const cell of drawOrder(scene, cam)) {
    const box = scene.boxes[cell.box];
    for (const face of cell.faces) {
      if (!faces(cam, face.dir)) continue;
      const paint = paintOf(box, face.dir);
      const corners = faceCorners(cell, face.dir);
      const pts = corners.map(P);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < 4; k += 1) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      ctx.fillStyle = paint.fill;
      ctx.fill();
      // The fill's own colour round the edge closes the hairline gaps between faces.
      ctx.strokeStyle = paint.fill;
      ctx.lineWidth = 1;
      ctx.stroke();
      // Brick edges, drawn just inside the face so they touch only its fill (D-40).
      const mx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
      const my = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
      ctx.strokeStyle = paint.edge;
      ctx.lineWidth = lw;
      const segs = edgeSegments(corners, face.dir);
      for (let k = 0; k < 4; k += 1) {
        if (!face.edges[k]) continue;
        const [p, q] = segs[k].map(P);
        let nx = q[1] - p[1];
        let ny = p[0] - q[0];
        const len = Math.hypot(nx, ny) || 1;
        nx /= len;
        ny /= len;
        if ((mx - p[0]) * nx + (my - p[1]) * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        const o = lw / 2;
        ctx.beginPath();
        ctx.moveTo(p[0] + nx * o, p[1] + ny * o);
        ctx.lineTo(q[0] + nx * o, q[1] + ny * o);
        ctx.stroke();
      }
      if (face.dir === 'top') {
        const [ex, ey] = P([cell.x + 0.5, cell.y + 0.5, cell.z + 1]);
        ctx.save();
        ctx.beginPath();
        ctx.transform(a, b, c, d, ex, ey);
        ctx.arc(0, 0, 0.3, 0, 2 * Math.PI);
        ctx.restore();
        ctx.lineWidth = Math.max(1, lw * 0.6);
        ctx.stroke();
      }
    }
  }
}

export interface TurnViewOptions {
  /** The width the canvas may take, in CSS pixels; default the container's, else 480. */
  readonly maxWidth?: number;
  /** True when the visitor asks for reduced motion; default the media query. */
  readonly reducedMotion?: () => boolean;
  /** The animation frame clock; default the browser's. */
  readonly requestFrame?: (cb: (t: number) => void) => number;
  readonly cancelFrame?: (id: number) => void;
  /** A clock in milliseconds for the cost of a drawing; default `performance.now`. */
  readonly now?: () => number;
  /** Tells when the canvas comes into view or leaves it; default an IntersectionObserver, and with none, always in view. */
  readonly observe?: (target: Element, onChange: (inView: boolean) => void) => () => void;
  /** The frame the page already shows (CR-4): the view takes it over; default a new one. */
  readonly frame?: TurnFrame;
  /**
   * The window's height its size is capped by (D-111), taken once: default the window's at mount. It is taken again
   * only on a resize that changes the window's width or on a turn of the phone, never on every frame, so a phone's
   * address bar showing or hiding while the page scrolls does not change the canvas under the thumb (R7.1-1, D-114).
   */
  readonly viewportHeight?: number | null;
  /** Where it starts, and whether paused: the view before it on the page, for new bricks (D-111); default START, paused under reduced motion. */
  readonly start?: { readonly angle: number; readonly tilt: number; readonly paused: boolean };
}

/**
 * While it turns by itself, a drawing may take at most this share of the time (R4.1-6): after a drawing that took c
 * ms the next waits until c / share ms have passed since it began, so on a large model on a slow phone it turns as
 * fast but with fewer frames, and the page's thread is free for the rest. A drag and the keys always draw at once.
 *
 * A drawing's cost is the larger of its script's time and how late the next frame came after it, less one frame
 * (FRAME_MS): most of a large canvas's cost is the browser's own painting of it, after the script, which only the
 * next frame's time shows. A drawing that fits in a frame is not slowed.
 */
export const DRAW_SHARE = 0.5;
export const FRAME_MS = 17;

const defaultObserve = (target: Element, onChange: (inView: boolean) => void): (() => void) => {
  const IO = (target.ownerDocument.defaultView as (Window & typeof globalThis) | null)?.IntersectionObserver;
  if (!IO) return () => undefined;
  const io = new IO((entries) => {
    for (const e of entries) onChange(e.isIntersecting);
  });
  io.observe(target);
  return () => io.disconnect();
};

export interface TurnViewHandle {
  readonly element: HTMLElement;
  angle(): number;
  tilt(): number;
  paused(): boolean;
  setPaused(paused: boolean): void;
  /** Turns to an angle and a tilt. */
  setView(angle: number, tilt: number): void;
  redraw(): void;
  /** The scene and the colours it was last drawn with (tests). */
  scene(): Scene;
  background(): string;
  destroy(): void;
}

export function mountTurnView(bricks: readonly Brick[], dims: Dims, opts: TurnViewOptions = {}): TurnViewHandle {
  const doc = document;
  const win = doc.defaultView;
  const requestFrame = opts.requestFrame ?? ((cb: (t: number) => void) => win?.requestAnimationFrame(cb) ?? 0);
  const cancelFrame = opts.cancelFrame ?? ((id: number) => win?.cancelAnimationFrame(id));
  const reduced = opts.reducedMotion ?? (() => win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const now = opts.now ?? (() => win?.performance?.now() ?? Date.now());

  const { element, canvas, failed, pause } = opts.frame ?? turnFrame(dims, bricks.length, opts.start?.paused ?? reduced());
  pause.disabled = false;

  let theme: ThemeColours = readThemeColours(doc);
  let scene = turnScene(bricks, dims, theme);
  let angle: number = wrap(opts.start?.angle ?? START.angle);
  let tilt: number = Math.max(0, Math.min(90, opts.start?.tilt ?? START.tilt));
  let isPaused = opts.start?.paused ?? reduced();
  /** The window's height and width the size was taken at (R7.1-1). */
  let vh: number | null = opts.viewportHeight !== undefined ? opts.viewportHeight : win?.innerHeight || null;
  let vw = win?.innerWidth ?? 0;
  /** On the screen (scrolled into view): off it, the view does not turn or draw (R4.1-6). */
  let inView = true;
  /** When the last drawing of the turning began, on the frame clock, and what it cost (R4.1-6). */
  let drawnAt: number | null = null;
  let cost = 0;
  /** The last frame drew: the next frame's time tells what its painting cost. */
  let justDrew = false;
  let frame = 0;
  let last: number | null = null;
  let dragging: { id: number; x: number; y: number } | null = null;

  const label = (): void => {
    canvas.dataset.angle = String(normal(angle));
    canvas.dataset.tilt = String(Math.round(tilt));
    const where = isPaused ? `seen from the ${seenFrom(angle)}, ${Math.round(tilt)} degrees above level` : 'turning by itself';
    canvas.setAttribute('aria-label', `The whole model in 3D, ${where}`);
  };

  const draw = (): void => {
    const avail = opts.maxWidth ?? (element.parentElement?.clientWidth || 480);
    // The same size as the frame was given before this module arrived, so the box keeps its height (AC-83 (d)).
    sizeCanvas(canvas, avail, vh);
    const width = canvas.width;
    const height = canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      failed.hidden = false;
      canvas.hidden = true;
      return;
    }
    failed.hidden = true;
    canvas.dataset.bg = theme.canvas;
    paintTurn(ctx, scene, camera(angle, tilt), theme.canvas, width, height);
  };

  const tick = (t: number): void => {
    frame = 0;
    if (isPaused) {
      last = null;
      return;
    }
    // The step is kept whole, not rounded: at 240 or 360 frames a second it is under 0.05 degree (R4.1-2).
    if (last !== null && dragging === null) angle = wrap(angle + (SPEED * Math.min(250, t - last)) / 1000);
    last = t;
    // A frame is drawn only when the drawings so far take at most DRAW_SHARE of the time (R4.1-6); the angle still
    // moves with the clock, so a skipped frame changes how smooth it is, not how fast it turns.
    label();
    if (justDrew && drawnAt !== null) cost = Math.max(cost, t - drawnAt - FRAME_MS);
    justDrew = false;
    if (drawnAt === null || t - drawnAt >= cost / DRAW_SHARE) {
      drawnAt = t;
      const begin = now();
      draw();
      cost = now() - begin;
      justDrew = true;
    }
    frame = requestFrame(tick);
  };
  const run = (): void => {
    if (frame === 0 && !isPaused && inView) frame = requestFrame(tick);
  };
  const stop = (): void => {
    if (frame !== 0) cancelFrame(frame);
    frame = 0;
    last = null;
    drawnAt = null;
    justDrew = false;
  };

  const setPaused = (p: boolean): void => {
    isPaused = p;
    pauseWords(pause, p);
    label();
    if (p) stop();
    else run();
  };
  pause.addEventListener('click', () => setPaused(!isPaused));

  const setView = (a: number, tl: number): void => {
    angle = wrap(a);
    tilt = Math.max(0, Math.min(90, tl));
    label();
    draw();
  };

  canvas.addEventListener('keydown', (e) => {
    const turnBy = keyIndex('turnTurn', e.key);
    const tiltBy = keyIndex('turnTilt', e.key);
    if (turnBy >= 0) setView(angle + (turnBy === 0 ? -KEY_TURN : KEY_TURN), tilt);
    else if (tiltBy >= 0) setView(angle, tilt + (tiltBy === 0 ? KEY_TILT : -KEY_TILT));
    else return;
    e.preventDefault();
  });

  canvas.addEventListener('pointerdown', (e) => {
    dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== dragging.id) return;
    const dx = e.clientX - dragging.x;
    const dy = e.clientY - dragging.y;
    dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
    // A drag to the right turns the model to the right (the viewer moves left round it); a drag down shows more of the top.
    setView(angle - dx * 0.5, tilt + dy * 0.4);
  });
  const endDrag = (e: PointerEvent): void => {
    if (!dragging || e.pointerId !== dragging.id) return;
    dragging = null;
    canvas.releasePointerCapture?.(e.pointerId);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  const onTheme = (): void => {
    theme = readThemeColours(doc);
    scene = turnScene(bricks, dims, theme);
    draw();
  };
  doc.addEventListener('hw-themechange', onTheme);
  // A new width or a turned phone: the size is taken again and drawn once, paused or not (R7.1-1). A change of height
  // alone (a mobile address bar) keeps it.
  const onResize = (e: Event): void => {
    const w = win?.innerWidth ?? 0;
    if (e.type !== 'orientationchange' && w === vw) return;
    vw = w;
    vh = win?.innerHeight || null;
    draw();
  };
  win?.addEventListener('resize', onResize);
  win?.addEventListener('orientationchange', onResize);
  const print = win?.matchMedia?.('print');
  print?.addEventListener?.('change', onTheme);

  setPaused(isPaused);
  draw();
  // Scrolled out of view, it stops turning; back in view, it goes on (R4.1-6).
  const unobserve = (opts.observe ?? defaultObserve)(canvas, (v) => {
    inView = v;
    if (v) run();
    else stop();
  });

  return {
    element,
    angle: () => normal(angle),
    tilt: () => tilt,
    paused: () => isPaused,
    setPaused,
    setView,
    redraw: draw,
    scene: () => scene,
    background: () => theme.canvas,
    destroy: () => {
      stop();
      unobserve();
      doc.removeEventListener('hw-themechange', onTheme);
      win?.removeEventListener('resize', onResize);
      win?.removeEventListener('orientationchange', onResize);
      print?.removeEventListener?.('change', onTheme);
    },
  };
}
