/**
 * The page (milestones 1 to 7): "Start from", one pull-down (CR-5) of the
 * samples, a `.vox` file, a picture and the draw editor; the layer text box;
 * "Make bricks"; Undo, Redo and "Start over"; and the result: the brick count
 * and the verdict, the turning 3D view on every tab (CR-4), the summary card,
 * "Improve the layout" (its search in a Web Worker), the tabs "Layers", "3D"
 * (the isometric view), "Steps" and "Parts", the flagged bricks, "Add
 * supports" when something floats, and the two downloads. No sign-in is
 * needed; the sign-in controls sit at the right of the top bar after the
 * theme switch. Signed in (milestone 5a), "Save" and
 * "Save as new" keep the model in the person's account, and "My models"
 * (`#/models`) lists what they saved; a change of person closes a model that
 * came from an account (AC-58).
 *
 * The page holds one state (SPEC section 4, "The page's pair"): the model and
 * its tiling (or none), the saved row it was opened from (milestone 5; none
 * until then), and what the page needs to show it again (its layer text, its
 * name, how it was made, the sample it is while it is that sample unchanged,
 * a file's notes and a picture's settings). Every change makes a new state:
 * the one before goes into the History (AC-28), the draft is kept (AC-29),
 * and everything on the page is drawn from the new one. Any change to the
 * model clears the tiling; picking a sample replaces the whole pair with the
 * sample and its own tiling, made at once (AC-81). A "Make bricks" or a file
 * still on its way when the state changes is dropped.
 */
import { EFFORTS, ENGINE_VERSION, type Effort } from '../core/improve';
import { limitMessage, parseLayerText, serializeLayerText, type ParseError } from '../core/layer-text';
import { LIMITS } from '../core/limits';
import { toLDraw, safeFileName } from '../core/ldraw';
import { metrics } from '../core/metrics';
import { emptyModel, filledCount, formatCount, sizeText, type Model } from '../core/model';
import { partsCsv, partsList } from '../core/parts';
import { PALETTE } from '../core/palette';
import { checkPicture, fitPictureBase, gridFromRgba, looksLikePicture, pictureBase, type PictureBase, type PictureColour } from '../core/picture';
import { emailCodeButton, googleButton } from '../lib/auth';
import { LIMIT_SENTENCE, RepoError, type AdminRepository, type Flat, type ModelRepository, type SavedModel, type SharedReader, type SourceKind } from '../lib/models';
import { mountAboutView } from './about-view';
import { mountAdminView } from './admin-view';
import { I_BUILT_THIS, mountSharedView, type SharedPayload } from './shared-view';
import { checkModel, type Check, type FlaggedBrick } from '../core/stability';
import { buildSteps, type StepsResult } from '../core/steps';
import { addSupports, supportsText } from '../core/supports';
import { brickText, readBrickText, tileGreedy, validateTiling, type Brick } from '../core/tiling';
import { parseVox } from '../core/vox';
import { SAMPLES, type Sample } from '../samples';
import type { FromWorker, ToWorker } from '../worker/protocol';
import { el } from './dom';
import { DraftStore, type Draft } from './draft';
import { DRAW_SIZE, mountEditor, resizeModel } from './editor';
import { History } from './history';
import { mountIsoView, type IsoViewHandle } from './iso';
import { mountLayerView, type Flag, type LayerView } from './layer-view';
import { mountModelsView, type ModelsView } from './models-view';
import { flagsContent, partsTable, summaryContent } from './result-parts';
import { clearWaitingSave, markWaitingSave, takeWaitingSave, waitingStillFresh, type TabStore } from './return-route';
import { BUILT_THANKS, changeText, CHECK, improvingText, madeText, NOTHING_TO_COPY, openedText, pickedText, saveFailedText, savedNamedText, startFromText, STATES } from './states';
import { mountStepsView, type StepsView } from './steps-view';
import { mountTabs } from './tabs';
import type { TurnViewHandle } from './turn-view';
import { sizeCanvas, TURN_HEADING, turnFrame } from './turn-frame';
import { isKey } from './keys';
import { cutName, MAX_NAME, nameAllowed, nameBox } from './names';

/** The turning 3D view's module, a chunk of its own loaded on demand (AC-80 (f)). */
export type TurnViewModule = typeof import('./turn-view');

export const APP_NAME = 'Brick by Constraint';
export const PROMISE =
  'Turn a shape made of cubes into standard bricks you can buy and snap together. See it layer by layer and in 3D, and get a parts list and a file for LDraw programs. No sign-in needed.';
export const MAKE_BRICKS = 'Make bricks';
export const APPLY_TEXT = 'Apply text';
export const LDRAW_BUTTON = 'LDraw file';
export const CSV_BUTTON = 'Parts list (CSV)';
export const UNDO = 'Undo';
export const REDO = 'Redo';
export const START_OVER = 'Start over';
export const START_OVER_YES = 'Yes, start over';
export const START_OVER_NO = 'Keep my model';
export const START_OVER_ASK = 'Start over? This empties your model, its bricks and the work kept in this browser.';
export const OPEN_VOX = 'Open a .vox file';
export const OPEN_PICTURE = 'Open a picture';
export const DRAW = 'Draw';
export const NOT_A_FILE = 'This file is not a .vox file, a PNG or a JPEG.';
export const COPIED = 'Copied the layer text.';
export const COPY_FAILED = 'Could not copy. The layer text box holds the same text: select it and copy it.';
export const IMPROVE = 'Improve the layout';
export const TRY_ANOTHER = 'Try another layout';
export const CANCEL = 'Cancel';
/** What the search does, with the score's weights from limits.json (AC-45). */
export const IMPROVE_HINT = `The search tries other bricks for the same shape. It never adds a floating, hung or weak brick or a piece. Then it lowers a score of ${LIMITS.wCount} for each brick and ${LIMITS.wSeam} for each stacked seam, so it may add a brick to take away ${Math.floor(LIMITS.wCount / LIMITS.wSeam) + 1} stacked seams.`;
export const EFFORT_LABELS: Record<Effort, string> = { quick: 'Quick', normal: 'Normal', thorough: 'Thorough' };
/** The largest seed: the generator takes 32 bits. */
export const MAX_SEED = 4294967295;
/** The name of a model typed or drawn from scratch. */
export const DEFAULT_NAME = 'Model';
export { cutName, MAX_NAME, nameAllowed };

export type Source = SourceKind;
export const SAVE = 'Save';
export const SAVE_AS_NEW = 'Save as new';
export const SAVE_MODEL = 'Save model';
export const NOT_NOW = 'Not now';
export const MY_MODELS = 'My models';

/** The signed-in person, as the page needs them. */
export interface Person {
  readonly id: string;
  readonly email: string | null;
}

/** What the page needs from sign-in and the database (milestone 5); absent in a build without the Supabase values. */
export interface AccountDeps {
  /** Calls back with the person (null: nobody) at once or soon, and again on every change. */
  onPerson(cb: (p: Person | null) => void): void;
  /** That person's saved models. */
  repoFor(personId: string): ModelRepository;
  /** Leaves for Google's sign-in, after keeping the route (the waiting save is kept when Save is pressed). */
  signInWithGoogle(): void;
  /** Opens the top bar's "Email code" form. */
  openEmailCode(): void;
  /** Reads shared models, signed in or not (AC-60). */
  shared(): SharedReader;
  /** That person's admin functions (AC-65); the database refuses a non-admin. */
  adminFor(personId: string): AdminRepository;
}

/**
 * Opens the top bar's email form (AC-55: Save signed out "opens the sign-in panel"). It waits a task, because the
 * panel closes on any click outside it and the click on Save is outside it; a form already open gets the focus.
 */
export function openEmailPanel(root: ParentNode = document, later: (f: () => void) => void = (f) => void setTimeout(f, 0)): void {
  later(() => {
    const button = root.querySelector<HTMLButtonElement>('#signin button.hw-signin-magic');
    if (!button) return;
    if (button.getAttribute('aria-expanded') === 'true') root.querySelector<HTMLInputElement>('#signin input[type="email"], #signin input.hw-signin-code-input')?.focus();
    else button.click();
  });
}

/** A layout's settings (AC-54): empty for the greedy tiling; seed, effort and engine version for an improved one. */
export type Settings = Readonly<Record<string, string | number>>;

/** The settings of a draft or a saved row, kept only when they are an improved layout's (seed, effort, engine). */
export function readSettings(x: unknown): Settings {
  if (typeof x !== 'object' || x === null) return {};
  const o = x as Record<string, unknown>;
  const seed = o.seed;
  const effort = o.effort;
  const engine = o.engine;
  if (typeof seed !== 'number' || !Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED) return {};
  if (typeof effort !== 'string' || !(EFFORTS as readonly string[]).includes(effort)) return {};
  if (typeof engine !== 'number' || !Number.isSafeInteger(engine)) return {};
  return { seed, effort, engine };
}

/** The search's worker as the page uses it: a `Worker`, or a fake in tests. */
export interface WorkerLike {
  postMessage(m: ToWorker): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

/** The search's module worker (src/worker/), a file of its own on the same origin. */
export function startWorker(): WorkerLike {
  return new Worker(new URL('../worker/improve.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/** Words the results' status from the verdict of the bricks shown (none without bricks). */
type Say = (verdict: string | undefined) => string;

/** A picture and its settings, so a change of a setting makes the model again from the same pixels (AC-26). */
export interface PictureSource {
  /** The picture averaged down once, with its size, never its full-size pixels (R2.1-5). */
  readonly grid: PictureBase;
  readonly levels: number;
  readonly invert: boolean;
  readonly colour: PictureColour;
}

export interface PageState {
  /** The layer text of the model ('' with no model). */
  readonly text: string;
  readonly model: Model | null;
  readonly bricks: Brick[] | null;
  readonly name: string;
  readonly source: Source;
  /** The sample this is, exactly while it is that sample's text unchanged (AC-81). */
  readonly sampleId: string | null;
  /** The saved row it was opened from or saved as (milestone 5): Save's target through edits of this model (AC-57). */
  readonly row: string | null;
  /** The person whose account the model came from (opened or saved by them), else null: closed on a change of person (AC-58). */
  readonly owner: string | null;
  /** Which model this is: a new sample, file, drawing from nothing or "Start over" makes a new one. */
  readonly lineage: number;
  readonly notes: readonly string[];
  readonly picture: PictureSource | null;
  /** The tiling's settings: an improved layout's seed, effort and engine version, else empty. */
  readonly settings: Settings;
}

/** A file as the page reads it: a `File`, or `{ name, size, arrayBuffer }` in tests. */
export interface FileLike {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface DecodedPicture {
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}

export interface AppOptions {
  /** Draws the sign-in controls into the element; null or absent when the build has no Supabase values. */
  readonly mountSignIn?: ((el: HTMLElement) => void) | null;
  /** Saves a file for the visitor; default a link with `download`. */
  readonly download?: (fileName: string, type: string, text: string) => void;
  /** Lets the page paint "Making bricks..." before the work; default one task later. */
  readonly yieldToPage?: () => Promise<void>;
  /** The tiler; default `tileGreedy` (tests pass one that fails). */
  readonly tile?: (m: Model) => Brick[];
  /** Decodes a PNG or JPEG with the browser's own decoder; default `createImageBitmap` and a canvas. */
  readonly decodePicture?: (bytes: Uint8Array, type: 'png' | 'jpeg') => Promise<DecodedPicture>;
  /** Where the draft is kept; default the browser's local storage. Null keeps none. */
  readonly drafts?: DraftStore | null;
  /** Puts text on the clipboard; default `navigator.clipboard.writeText`. */
  readonly copyText?: (text: string) => Promise<void>;
  /** True when the visitor asks for reduced motion; default the media query. */
  readonly reducedMotion?: () => boolean;
  /** Counts an event (AC-62); default `window.hintwise?.track`, which the deploy adds. */
  readonly track?: (name: string, props: Record<string, string>) => void;
  /** Starts the search's Web Worker (AC-49); default the module worker in src/worker/. Tests pass a fake. */
  readonly createWorker?: () => WorkerLike;
  /** Loads the turning 3D view (AC-80 (f)); default a dynamic import, which Vite makes a chunk of its own. */
  readonly loadTurnView?: () => Promise<TurnViewModule>;
  /** Sign-in and saved models (milestone 5); null or absent: no Save, no "My models" (a build without Supabase values). */
  readonly account?: AccountDeps | null;
  /** This tab's storage for the waiting save (AC-55); default sessionStorage. */
  readonly tabStorage?: TabStore | null;
  /** The clock (ms), for the waiting save's age; default Date.now. */
  readonly now?: () => number;
}

export interface AppHandle {
  /** The model and its bricks as the page holds them (tests). */
  state(): { model: Model | null; bricks: Brick[] | null; name: string };
  /** The whole page state (tests). */
  page(): PageState;
  /** How many changes Undo and Redo can go through (tests). */
  history(): { undo: number; redo: number };
  /** Resolves when the last "Make bricks", file or "Add supports" has finished (tests). */
  settled(): Promise<void>;
  /** Resolves when the turning view for the bricks shown has been mounted, or its chunk has failed (tests). */
  turnSettled(): Promise<void>;
  /** The turning 3D view, once its chunk has arrived for the bricks shown (tests). */
  turnView(): TurnViewHandle | null;
  /** True while "Improve the layout" runs (tests). */
  improving(): boolean;
  /** The signed-in person as the page knows them (tests). */
  person(): Person | null;
  /** "My models" (tests). */
  models(): ModelsView;
  /** Resolves when the last Save has finished (tests). */
  saved(): Promise<void>;
}

/** Saves text as a file through a temporary link. */
export function downloadText(fileName: string, type: string, text: string, doc: Document = document): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function errorText(e: ParseError): string {
  return `Line ${e.line}: ${e.message} ${STATES.workspace.unchanged}`;
}

/** "castle.vox" gives "castle"; at most 60 characters, "Model" if nothing is left. */
export function nameFromFile(fileName: string): string {
  const base = cutName(fileName.replace(/\.[^.]*$/, '').trim()).trim();
  return base || DEFAULT_NAME;
}

/** The browser's own decoder: an image bitmap drawn on a canvas, read back as RGBA bytes. */
export async function decodeWithBrowser(bytes: Uint8Array, type: 'png' | 'jpeg'): Promise<DecodedPicture> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: `image/${type}` }));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { w: bitmap.width, h: bitmap.height, rgba: data.data };
  } finally {
    bitmap.close();
  }
}

/** The input types whose own Ctrl+Z is the browser's text undo. */
const TEXT_INPUTS = ['text', 'number', 'search', 'email', 'url', 'tel', 'password'];

/** True for a field where Ctrl+Z is the field's own undo (AC-28: the page's keys work outside text fields). */
export const isTextField = (t: EventTarget | null): boolean => {
  const e = t as HTMLElement | null;
  if (!e || !e.tagName) return false;
  if (e.tagName === 'TEXTAREA' || e.isContentEditable === true) return true;
  return e.tagName === 'INPUT' && TEXT_INPUTS.includes((e as HTMLInputElement).type);
};

type ChangeKind = 'type' | 'apply' | 'paint' | 'stroke' | 'resize' | 'pick' | 'file' | 'picture' | 'make' | 'supports' | 'improve' | 'open';

/** The result's tabs (SPEC section 4, screen 1). */
export type TabId = 'layers' | '3d' | 'steps' | 'parts';
export const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'layers', label: 'Layers' },
  { id: '3d', label: '3D' },
  { id: 'steps', label: 'Steps' },
  { id: 'parts', label: 'Parts' },
];

/** What the result shows for one tiling: its check (AC-35) and its steps (AC-38), made once. */
interface Shown {
  readonly model: Model;
  readonly bricks: Brick[];
  readonly check: Check;
  readonly steps: StepsResult;
  /** The step the Steps tab is on, kept while these bricks are shown (R3.1-2). */
  step: number;
}

/** A search the page started: its worker and what it runs on. */
interface Running {
  readonly worker: WorkerLike;
  readonly model: Model;
  readonly bricks: Brick[];
  readonly seed: number;
  readonly effort: Effort;
  /** "Cancel" was pressed: the words under the bar say "Stopping..." until it ends. */
  stopping: boolean;
}

/** Each brick's flag for the views (AC-36), by its index. */
export function flagsOf(check: Check): (Flag | null)[] {
  const { status, weak } = check.statuses;
  return status.map((st, i) => (st === 'floating' ? 'floating' : st === 'hung' ? 'hung' : weak[i] ? 'weak' : null));
}

export function mountApp(root: HTMLElement, opts: AppOptions = {}): AppHandle {
  const download = opts.download ?? ((f: string, t: string, s: string) => downloadText(f, t, s));
  const yieldToPage = opts.yieldToPage ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
  const tile = opts.tile ?? tileGreedy;
  const decodePicture = opts.decodePicture ?? decodeWithBrowser;
  const drafts = opts.drafts === undefined ? new DraftStore() : opts.drafts;
  const copyText = opts.copyText ?? ((t: string) => navigator.clipboard.writeText(t));
  const reducedMotion = opts.reducedMotion ?? (() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const createWorker = opts.createWorker ?? startWorker;
  const loadTurnView = opts.loadTurnView ?? (() => import('./turn-view'));
  const account = opts.account ?? null;
  const now = opts.now ?? (() => Date.now());
  const tabStore: TabStore | null =
    opts.tabStorage !== undefined
      ? opts.tabStorage
      : (() => {
          try {
            return window.sessionStorage;
          } catch {
            return null;
          }
        })();
  const track =
    opts.track ??
    ((name: string, props: Record<string, string>) => {
      try {
        (window as { hintwise?: { track?: (n: string, p: Record<string, string>) => void } }).hintwise?.track?.(name, props);
      } catch {
        // Counting must never break the page.
      }
    });

  // ---- The top bar: the name, the theme switch, then sign-in at the right.
  const signin = el('div', { id: 'signin', role: 'region', 'aria-label': 'Account' });
  // "My models" shows for a signed-in person (milestone 5).
  const myModelsLink = el('a', { href: '#/models', id: 'my-models-link', class: 'nav-link', text: MY_MODELS, hidden: true });
  // "Admin" shows for an admin only (AC-65); About for everyone (AC-67).
  const adminLink = el('a', { href: '#/admin', id: 'admin-link', class: 'nav-link', text: 'Admin', hidden: true });
  const nav = el(
    'nav',
    { class: 'top-nav', 'aria-label': 'Pages' },
    el('a', { href: '#/', class: 'nav-link', text: 'Workspace' }),
    myModelsLink,
    adminLink,
    el('a', { href: '#/about', id: 'about-link', class: 'nav-link', text: 'About' }),
  );
  const header = el('header', { class: 'top-bar' }, el('h1', { text: APP_NAME }), nav, el('div', { class: 'top-actions' }, el('hw-theme-toggle' as 'div'), signin));

  // ---- Start from (CR-5, AC-84): one disclosure button that shows and hides the list of the samples, the two files
  // and drawing. Closed it takes one row; the list pushes the editor down when it opens, so nothing lies over it (D-112).
  const startToggle = el('button', { type: 'button', id: 'start-toggle', class: 'start-toggle', 'aria-expanded': 'false', 'aria-controls': 'start-list', text: STATES.startFrom.none });
  const sampleList = el('ul', { class: 'samples', 'aria-label': 'Samples' });
  const sampleButtons = new Map<string, HTMLButtonElement>();
  for (const s of SAMPLES) {
    const b = el('button', { type: 'button', class: 'sample', 'data-sample': s.id, 'aria-pressed': 'false', 'aria-describedby': `sample-${s.id}` }, s.name);
    sampleButtons.set(s.id, b);
    sampleList.append(el('li', {}, b, el('span', { id: `sample-${s.id}`, class: 'sample-note', text: s.description })));
    b.addEventListener('click', () => {
      // The list closes first, so the scroll to the result measures the page as it will be (AC-84 (e)).
      closeStart();
      pickSample(s);
      // D-26, amended by CR-5 (D-112): the pressed button is hidden now, so the focus goes to "Start from", which names
      // the sample; the page has already scrolled to the result, and the focus does not scroll it back.
      startToggle.focus({ preventScroll: true });
    });
  }
  const voxInput = el('input', { type: 'file', id: 'open-vox', class: 'visually-hidden', accept: '.vox', tabindex: -1, 'aria-hidden': 'true' });
  const pictureInput = el('input', { type: 'file', id: 'open-picture', class: 'visually-hidden', accept: 'image/png,image/jpeg,.png,.jpg,.jpeg', tabindex: -1, 'aria-hidden': 'true' });
  const openVox = el('button', { type: 'button', text: OPEN_VOX });
  const openPicture = el('button', { type: 'button', text: OPEN_PICTURE });
  const drawButton = el('button', { type: 'button', text: DRAW });
  /** A choice that leaves the list: it closes, and the focus waits on "Start from" (the file dialog gives it back there). */
  const leaveStart = (): void => {
    closeStart();
    startToggle.focus({ preventScroll: true });
  };
  openVox.addEventListener('click', () => {
    leaveStart();
    voxInput.click();
  });
  openPicture.addEventListener('click', () => {
    leaveStart();
    pictureInput.click();
  });
  const startList = el(
    'div',
    { id: 'start-list', class: 'start-list' },
    sampleList,
    el('p', { class: 'file-actions' }, openVox, openPicture, drawButton),
    el('p', { class: 'hint', text: 'You can also drop a .vox file or a PNG or JPEG picture on the page. Files stay in your browser.' }),
  );
  const start = el('section', { class: 'start', 'aria-labelledby': 'start-heading' }, el('h2', { id: 'start-heading' }, startToggle), startList, voxInput, pictureInput);
  /** Opens or closes the list; closed is a class, so the page's own tests can still press the samples (AC-84 (h)). */
  function setStartOpen(open: boolean): void {
    start.classList.toggle('open', open);
    startToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function closeStart(): void {
    setStartOpen(false);
  }
  startToggle.addEventListener('click', () => setStartOpen(startToggle.getAttribute('aria-expanded') !== 'true'));
  // Escape closes the list from the button or from inside it, and gives the focus to the button (AC-84 (f)).
  start.addEventListener('keydown', (e) => {
    if (!isKey('startClose', e) || startToggle.getAttribute('aria-expanded') !== 'true') return;
    e.preventDefault();
    closeStart();
    startToggle.focus();
  });

  // ---- The model: its words, the picture's settings, Undo and Redo, the layer text, "Make bricks" and the editor.
  const modelStatus = el('p', { id: 'model-status', class: 'model-status', role: 'status', text: STATES.workspace.empty });
  const notesList = el('ul', { class: 'notes', 'aria-label': 'Notes about the file' });
  const levels = el('input', { type: 'number', id: 'picture-levels', min: 1, max: LIMITS.maxLevels, step: 1, value: LIMITS.defaultLevels, inputmode: 'numeric' });
  const pictureColour = el('select', { id: 'picture-colour' });
  pictureColour.append(el('option', { value: 'picture', text: 'From the picture' }));
  for (const p of PALETTE) pictureColour.append(el('option', { value: p.index, text: p.name }));
  const invert = el('input', { type: 'checkbox', id: 'picture-invert' });
  const pictureControls = el(
    'fieldset',
    { class: 'picture-controls', hidden: true },
    el('legend', { text: 'Picture' }),
    el('p', {}, el('label', { for: 'picture-levels', text: 'Height levels' }), levels),
    el('p', {}, el('label', { for: 'picture-colour', text: 'Colour' }), pictureColour),
    el('p', { class: 'check' }, invert, el('label', { for: 'picture-invert', text: 'Invert (Dark is tall)' })),
  );
  const undoButton = el('button', { type: 'button', text: UNDO, 'aria-keyshortcuts': 'Control+Z' });
  const redoButton = el('button', { type: 'button', text: REDO, 'aria-keyshortcuts': 'Control+Shift+Z' });
  const startOver = el('button', { type: 'button', text: START_OVER });
  const startOverYes = el('button', { type: 'button', text: START_OVER_YES });
  const startOverNo = el('button', { type: 'button', text: START_OVER_NO });
  const confirmBox = el('div', { class: 'confirm', role: 'group', 'aria-label': START_OVER, hidden: true }, el('p', { text: START_OVER_ASK }), el('p', { class: 'actions' }, startOverYes, startOverNo));
  const hint = el('p', {
    id: 'layer-text-hint',
    class: 'hint',
    text: 'A "layer 0" line starts the bottom layer (Layer 1 on the page), then its rows, the north row first. Use . for an empty cell, and 1 to 9 or a to g for the 16 colours.',
  });
  const textBox = el('textarea', { id: 'layer-text', class: 'layer-text', rows: 12, spellcheck: 'false', autocomplete: 'off', 'aria-describedby': 'layer-text-hint model-status' });
  const apply = el('button', { type: 'button', id: 'apply-text', text: APPLY_TEXT });
  const make = el('button', { type: 'button', id: 'make', class: 'primary', disabled: true, text: MAKE_BRICKS });
  const draftStatus = el('p', { id: 'draft-status', class: 'hint', hidden: true });
  const gridNote = el('p', { class: 'hint grid-note', hidden: true, text: 'The grid shows your current model. The text above has an error.' });

  // Save and Save as new (AC-55, AC-57): signed in, a name is asked for a new row; signed out, the page asks for a sign-in.
  const saveButton = el('button', { type: 'button', id: 'save', class: 'primary', text: SAVE });
  const saveAsNew = el('button', { type: 'button', id: 'save-as-new', text: SAVE_AS_NEW, hidden: true });
  const saveName = nameBox(el('input', { type: 'text', id: 'save-name', autocomplete: 'off', spellcheck: 'false' }));
  const saveConfirm = el('button', { type: 'submit', id: 'save-confirm', class: 'primary', text: SAVE_MODEL });
  const saveCancel = el('button', { type: 'button', text: NOT_NOW });
  const savePrompt = el('form', { class: 'save-prompt', hidden: true }, el('label', { for: 'save-name', text: 'Name' }), saveName, el('p', { class: 'actions' }, saveConfirm, saveCancel));
  const saveSignIn = el('p', { class: 'save-signin actions', hidden: true });
  if (account) saveSignIn.append(googleButton(() => account.signInWithGoogle()), emailCodeButton(() => account.openEmailCode()));
  const saveStatus = el('p', { id: 'save-status', class: 'save-status', role: 'status' });
  const saveArea = el('div', { class: 'save-area', hidden: !account }, el('p', { class: 'actions' }, saveButton, saveAsNew), savePrompt, saveSignIn, saveStatus);

  const editorView = mountEditor({ onEdit: (next, continues) => edit(next, continues ? 'stroke' : 'paint'), onResize: (w, d, h) => resize(w, d, h), onCopy: () => void copyLayerText() });
  const editor = el(
    'section',
    { class: 'editor', 'aria-labelledby': 'model-heading' },
    el('h2', { id: 'model-heading', text: 'Your model' }),
    modelStatus,
    notesList,
    pictureControls,
    el('p', { class: 'actions history-actions' }, undoButton, redoButton, startOver),
    confirmBox,
    el('label', { for: 'layer-text', text: 'Layer text' }),
    hint,
    textBox,
    el('p', { class: 'actions' }, apply, make),
    el('h3', { id: 'draw-heading', text: 'Draw' }),
    gridNote,
    editorView.element,
    draftStatus,
  );

  // ---- The result: the summary card, the tabs, the flagged bricks, the warning and the downloads.
  const resultsHeading = el('h2', { id: 'results-heading', text: 'Bricks', tabindex: -1 });
  const resultsStatus = el('p', { id: 'results-status', class: 'results-status', role: 'status', text: STATES.results.empty });
  const summary = el('div', { class: 'summary-card', role: 'group', 'aria-label': 'Check', hidden: true });
  const tabs = mountTabs(TABS, 'The bricks', 'layers', (id) => tabShown(id));
  const checks = el('div', { class: 'checks', hidden: true });
  const fallWarning = el('p', { class: 'fall-warning', hidden: true, text: CHECK.falls });
  const downloads = el('p', { class: 'downloads' });
  const downloadsBox = el('div', { class: 'downloads-box', hidden: true }, el('h3', { text: 'Downloads' }), fallWarning, downloads);
  // "Improve the layout" (AC-49, AC-50): the effort, the seed, the buttons, the progress and the card of what changed.
  const effortSelect = el('select', { id: 'improve-effort' });
  for (const e of EFFORTS) effortSelect.append(el('option', { value: e, text: EFFORT_LABELS[e] }));
  effortSelect.value = 'normal';
  const seedInput = el('input', { type: 'number', id: 'improve-seed', min: 0, max: MAX_SEED, step: 1, value: 1, inputmode: 'numeric' });
  const improveButton = el('button', { type: 'button', id: 'improve', text: IMPROVE });
  const tryAnother = el('button', { type: 'button', id: 'try-another', text: TRY_ANOTHER });
  const cancelButton = el('button', { type: 'button', id: 'improve-cancel', text: CANCEL, hidden: true });
  const bar = el('div', { class: 'improve-bar' });
  const progress = el('div', { class: 'improve-progress', role: 'progressbar', 'aria-label': 'Search progress', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, bar);
  const progressText = el('p', { class: 'improve-text' });
  const progressBox = el('div', { class: 'improve-running', hidden: true }, progress, progressText);
  const improveCard = el('p', { class: 'improve-result', hidden: true });
  const improveBox = el(
    'section',
    { class: 'improve', 'aria-labelledby': 'improve-heading', hidden: true },
    el('h3', { id: 'improve-heading', text: 'A better layout' }),
    el('p', { class: 'hint', text: IMPROVE_HINT }),
    el('p', { class: 'improve-controls' }, el('span', { class: 'field' }, el('label', { for: 'improve-effort', text: 'Effort' }), effortSelect), el('span', { class: 'field' }, el('label', { for: 'improve-seed', text: 'Seed' }), seedInput)),
    el('p', { class: 'actions' }, improveButton, tryAnother, cancelButton),
    progressBox,
    improveCard,
  );
  // The turning 3D view (AC-80, AC-83; CR-4): one box above the summary card and the tabs, shown on every tab, empty
  // with no model; its chunk is loaded when bricks are first shown (D-111). Its heading is for screen readers only.
  const turnSlot = el('div', { class: 'turn-slot' });
  const turnBox = el('div', { class: 'turn-box', hidden: true }, el('h3', { class: 'visually-hidden', text: TURN_HEADING }), turnSlot);
  const result = el('div', { id: 'result', class: 'result', hidden: true }, summary, improveBox, tabs.list, ...TABS.map((t) => tabs.panels[t.id]), checks, downloadsBox);
  // Save sits under the results' status, at the top of the results (M5a-O4): after Save signed out the top bar's email
  // form takes the focus and the page goes to the top, where on a desktop these words and buttons are in view too.
  // The turning view comes after it, so the Save words stay in the first screen (D-111).
  const results = el('section', { class: 'results', 'aria-labelledby': 'results-heading' }, resultsHeading, resultsStatus, saveArea, turnBox, result);

  const promise = el('p', { class: 'promise', text: PROMISE });
  const workspace = el('div', { class: 'workspace' }, el('div', { class: 'side' }, start, editor), results);
  // "My models" (AC-56, AC-64): its answers are used only while the person who asked is still signed in (AC-58).
  const modelsView = mountModelsView({
    repo: () => (account && person ? account.repoFor(person.id) : null),
    era: () => personEra,
    open: (m) => openSaved(m),
    renamed: (id, name) => onRows((st) => (st.row === id ? { ...st, name } : st)),
    deleted: (id) => onRows((st) => (st.row === id ? { ...st, row: null } : st)),
    allDeleted: () => onRows((st) => (st.owner !== null && st.owner === person?.id ? { ...st, row: null } : st)),
    download,
    copyText,
    track,
    origin: () => window.location.origin,
    now: () => new Date(now()),
  });
  const sharedView = mountSharedView({
    reader: () => account?.shared() ?? null,
    openCopy: (p) => openCopy(p),
    download,
    track,
    setTitle: (name) => {
      document.title = name ? `${name} · ${APP_NAME}` : baseTitle;
    },
  });
  const adminView = mountAdminView({ admin: () => (account && person ? account.adminFor(person.id) : null), era: () => personEra });
  const aboutView = mountAboutView();
  const baseTitle = document.title || APP_NAME;
  const main = el('main', {}, promise, workspace, modelsView.element, sharedView.element, adminView.element, aboutView);
  root.replaceChildren(header, main);
  opts.mountSignIn?.(signin);

  // ---- The state.
  let lineages = 0;
  const blank = (): PageState => ({ text: '', model: null, bricks: null, name: DEFAULT_NAME, source: 'drawn', sampleId: null, row: null, owner: null, lineage: (lineages += 1), notes: [], picture: null, settings: {} });
  let current: PageState = blank();
  const history = new History<PageState>(LIMITS.maxHistory);
  let lastKind: ChangeKind | 'restore' | null = null;
  /** Moves on every change, so a late "Make bricks" or file can tell it is stale. */
  let generation = 0;
  /** The text box's error, while it holds a text that is not a model (the model is unchanged). */
  let boxError: string | null = null;
  let drawSize: { w: number; d: number; h: number } = { w: DRAW_SIZE.w, d: DRAW_SIZE.d, h: DRAW_SIZE.h };
  let view: LayerView | null = null;
  let iso: IsoViewHandle | null = null;
  let stepsView: StepsView | null = null;
  let turn: TurnViewHandle | null = null;
  let turnModule: Promise<TurnViewModule> | null = null;
  /** The turning view's angle, tilt and Pause, kept for the next bricks shown, so it does not jump or start again (D-111). */
  let turnWas: { angle: number; tilt: number; paused: boolean } | null = null;
  /** Where the focus was in the view new bricks replace, given to the new view's same control (R7.1-2, D-114). */
  let turnFocus: 'canvas' | 'pause' | null = null;
  /** "Show stacked seams", kept from one result to the next (AC-52). */
  let seamsOn = false;
  let shown: Shown | null = null;
  /** The bricks "I built this" was pressed for on the Steps tab in this page view: each counts once (AC-62, R5b.1-4). */
  const builtFor = new WeakSet<Brick[]>();
  let pending: Promise<void> = Promise.resolve();
  /** The turning view's chunk on its way for the bricks shown (CR-4: loaded with them, not by a tab). */
  let turnPending: Promise<void> = Promise.resolve();
  /** The file being read: a file is used only while it is still the newest one chosen (R2.1-2). */
  let fileSeq = 0;
  /** The search running, if any (AC-49). */
  let running: Running | null = null;
  /** The last improved layout and its card's words; the card shows while that layout is shown (AC-50). */
  let improved: { bricks: Brick[]; text: string } | null = null;
  /** The signed-in person, and a count of changes of person: an answer from the database for an older one is dropped (AC-58). */
  let person: Person | null = null;
  let personEra = 0;
  /** People whose visit this page load has counted (AC-66). */
  const touched = new Set<string>();
  /** When Save was pressed signed out (AC-55): the first sign-in within 10 minutes asks for the name. */
  let waitingAt: number | null = takeWaitingSave(tabStore, now());
  /** A Save in flight (its promise, for the tests). */
  let saving: Promise<void> | null = null;
  let lastSave: Promise<void> = Promise.resolve();

  const sampleOf = (id: string | null): Sample | undefined => SAMPLES.find((s) => s.id === id);

  // ---- Drawing the page from the state.
  const emptyPanels = (): void => {
    for (const id of ['layers', '3d', 'parts'] as const) tabs.panels[id].replaceChildren(el('p', { class: 'panel-empty', text: STATES.results.empty }));
    tabs.panels.steps.replaceChildren(el('p', { class: 'panel-empty', text: STATES.steps.empty }));
  };

  const clearResult = (): void => {
    view?.destroy();
    iso?.destroy();
    stepsView?.destroy();
    if (turn) turnWas = { angle: turn.angle(), tilt: turn.tilt(), paused: turn.paused() };
    const focused = document.activeElement;
    if (focused && turnSlot.contains(focused)) turnFocus = focused.classList.contains('turn-canvas') ? 'canvas' : focused.classList.contains('turn-pause') ? 'pause' : null;
    turn?.destroy();
    view = null;
    iso = null;
    stepsView = null;
    turn = null;
    turnSlot.replaceChildren();
    shown = null;
    emptyPanels();
    summary.hidden = true;
    checks.hidden = true;
    downloadsBox.hidden = true;
    fallWarning.hidden = true;
    downloads.replaceChildren();
  };

  const supportsButton = (): HTMLButtonElement => {
    const b = el('button', { type: 'button', class: 'add-supports', text: CHECK.addSupports });
    b.addEventListener('click', () => supports());
    return b;
  };

  /** The Steps tab's content for the result shown (AC-40, AC-42); mounted while the tab is open. */
  const showSteps = (): void => {
    stepsView?.destroy();
    stepsView = null;
    if (!shown) {
      tabs.panels.steps.replaceChildren(el('p', { class: 'panel-empty', text: STATES.steps.empty }));
      return;
    }
    if (!shown.steps.ok) {
      tabs.panels.steps.replaceChildren(el('p', { class: 'steps-error', text: STATES.steps.error }), el('p', { class: 'actions' }, supportsButton()));
      return;
    }
    const at = shown;
    stepsView = mountStepsView(at.steps.ok ? at.steps.steps : [], at.model, { start: at.step, onStep: (i) => (at.step = i) });
    // "I built this" on the steps page (AC-62): once for these bricks, nothing stored.
    // Counted once for these bricks in this page view, also after an edit and Undo bring the same bricks back (R5b.1-4).
    const counted = (): boolean => builtFor.has(at.bricks);
    const built = el('button', { type: 'button', class: 'built', text: counted() ? BUILT_THANKS : I_BUILT_THIS, disabled: counted() });
    built.addEventListener('click', () => {
      if (counted()) return;
      builtFor.add(at.bricks);
      track('built', { from: 'steps' });
      built.textContent = BUILT_THANKS;
      built.disabled = true;
    });
    tabs.panels.steps.replaceChildren(stepsView.element, el('p', { class: 'actions' }, built));
    stepsView.redraw();
  };

  /** A tab was chosen: the views in it are drawn again at the width they now have; the Steps tab is mounted only while open. */
  function tabShown(id: TabId): void {
    result.dataset.tab = id;
    if (id === 'steps') showSteps();
    else if (stepsView) {
      stepsView.destroy();
      stepsView = null;
      tabs.panels.steps.replaceChildren();
    }
    if (id === 'layers') view?.redraw();
    // The turning view is outside the tabs since CR-4: a tab changes nothing of it, its Pause included (AC-83 (a)).
    if (id === '3d') iso?.redraw();
  }

  /**
   * The turning view for the bricks shown (AC-80, AC-83): its frame at once, at its size, and the view when its chunk
   * has arrived (loaded the first time bricks are shown); a failed load says the canvas sentence, and the next bricks
   * shown try again.
   */
  function showTurn(): void {
    const at = shown;
    if (!at || turn) return;
    const frame = turnFrame(at.model, at.bricks.length, turnWas?.paused ?? reducedMotion());
    turnSlot.replaceChildren(frame.element);
    // The window's height is taken once, here, and the view keeps it (R7.1-1).
    const viewportHeight = window.innerHeight || null;
    sizeCanvas(frame.canvas, turnSlot.clientWidth || 480, viewportHeight);
    // The focus that was on the view before these bricks goes to the new one's same control (R7.1-2): the canvas at
    // once, "Pause" when the view has taken the frame over (it is disabled until then).
    const refocus = turnFocus;
    turnFocus = null;
    if (refocus === 'canvas') frame.canvas.focus({ preventScroll: true });
    turnModule ??= loadTurnView();
    turnPending = turnModule.then(
      (mod) => {
        if (shown !== at || turn) return;
        turn = mod.mountTurnView(at.bricks, at.model, { reducedMotion, frame, start: turnWas ?? undefined, viewportHeight });
        if (refocus === 'pause' && document.activeElement === document.body) frame.pause.focus({ preventScroll: true });
      },
      () => {
        turnModule = null;
        if (shown !== at) return;
        // The frame stays, at its height, with the description; the canvas, "Pause" and the hint give way to the
        // canvas sentence (AC-83 (e); R7.1-3, D-114). The next bricks shown try again.
        const h = frame.element.getBoundingClientRect().height;
        if (h > 0) frame.element.style.minHeight = `${h}px`;
        frame.canvas.hidden = true;
        frame.pause.hidden = true;
        frame.hint.hidden = true;
        frame.failed.hidden = false;
      },
    );
  }

  /** "Show" on a flagged brick: the layer view moves to its layer and takes the focus (AC-36). */
  const showFlag = (f: FlaggedBrick): void => {
    tabs.select('layers');
    view?.setLayer(f.layer);
    view?.focus();
  };

  const showChecks = (check: Check): void => {
    checks.replaceChildren(...flagsContent(check, showFlag));
    checks.hidden = false;
  };

  const showSummary = (check: Check, bricks: number): void => {
    summary.replaceChildren(...summaryContent(check, bricks));
    if (check.floating.length > 0) summary.append(el('p', { class: 'actions' }, supportsButton()));
    summary.hidden = false;
  };

  const showResult = (m: Model, list: Brick[], name: string): void => {
    // A result replaces the one before it, and the one before stops listening (R1.1-1).
    clearResult();
    const check = checkModel(m, list);
    const flags = flagsOf(check);
    shown = { model: m, bricks: list, check, steps: buildSteps(list), step: 0 };
    const rows = partsList(list);
    view = mountLayerView(list, m, { flags, seams: seamsOn, onSeams: (on) => (seamsOn = on) });
    iso = mountIsoView(list, m, { flags });
    const table = partsTable(rows);
    // The name is read at the click: a first Save may name the model shown (AC-55).
    const nameNow = (): string => (current.bricks === list ? current.name : name);
    const ldraw = el('button', { type: 'button', class: 'download', text: LDRAW_BUTTON });
    const csv = el('button', { type: 'button', class: 'download', text: CSV_BUTTON });
    ldraw.addEventListener('click', () => {
      download(`${safeFileName(nameNow())}.ldr`, 'application/octet-stream', toLDraw(list, nameNow()));
      track('ldraw_downloaded', { from: 'workspace' });
    });
    csv.addEventListener('click', () => {
      download(`${safeFileName(nameNow())}-parts.csv`, 'text/csv', partsCsv(rows));
      track('csv_downloaded', { from: 'workspace' });
    });
    tabs.panels.layers.replaceChildren(view.element);
    tabs.panels['3d'].replaceChildren(iso.element);
    tabs.panels.parts.replaceChildren(el('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Parts list' }, table));
    showSummary(check, list.length);
    showChecks(check);
    fallWarning.hidden = check.floating.length === 0;
    downloads.replaceChildren(ldraw, csv);
    downloadsBox.hidden = false;
    view.redraw();
    iso.redraw();
    if (tabs.selected() === 'steps') showSteps();
    showTurn();
  };

  const doneText = (s: PageState): string => {
    if (!s.bricks) return STATES.results.empty;
    const verdict = shown?.check.verdict;
    return s.sampleId ? pickedText(s.name, s.bricks.length, formatCount, verdict) : madeText(s.bricks.length, formatCount, verdict);
  };

  /** Draws everything from the state; `fromBox` leaves the text box as the visitor typed it; `say` words the results' status from the verdict. */
  const render = (fromBox = false, say?: Say): void => {
    const s = current;
    if (!fromBox) textBox.value = s.text;
    if (boxError) {
      modelStatus.textContent = boxError;
      modelStatus.classList.add('error');
    } else {
      modelStatus.textContent = s.model ? sizeText(s.model) : STATES.workspace.empty;
      modelStatus.classList.remove('error');
    }
    gridNote.hidden = !(boxError && s.model);
    notesList.replaceChildren(...s.notes.map((n) => el('li', { text: n })));
    notesList.hidden = s.notes.length === 0;
    pictureControls.hidden = !s.picture;
    if (s.picture) {
      levels.value = String(s.picture.levels);
      pictureColour.value = String(s.picture.colour);
      invert.checked = s.picture.invert;
    }
    for (const [id, b] of sampleButtons) b.setAttribute('aria-pressed', id === s.sampleId ? 'true' : 'false');
    // The closed "Start from" names the sample exactly while it is shown selected (AC-84 (d), AC-81).
    const chosen = sampleOf(s.sampleId);
    startToggle.textContent = chosen ? startFromText(chosen.name) : STATES.startFrom.none;
    editorView.show(s.model ?? emptyModel(drawSize.w, drawSize.d, drawSize.h));
    make.disabled = !s.model || boxError !== null;
    undoButton.disabled = !history.canUndo();
    redoButton.disabled = !history.canRedo();
    result.hidden = !s.model;
    // The turning view's place: empty with no model, "No bricks yet." with a model and no bricks (AC-83 (e)).
    turnBox.hidden = !s.model;
    if (s.bricks && s.model) {
      if (s.bricks !== shown?.bricks) showResult(s.model, s.bricks, s.name);
    } else {
      clearResult();
      // No view to give the focus back to: a later view does not take it (R7.1-2).
      turnFocus = null;
      if (s.model) turnSlot.replaceChildren(el('p', { class: 'panel-empty', text: STATES.results.empty }));
    }
    improveBox.hidden = !(s.bricks && s.model);
    improveCard.hidden = !(improved && s.bricks === improved.bricks);
    improveCard.textContent = improveCard.hidden ? '' : (improved?.text ?? '');
    resultsStatus.textContent = say ? say(shown?.check.verdict) : doneText(s);
    renderAccount();
  };

  /** Save's buttons and the top bar's link, from the person and the state. */
  function renderAccount(): void {
    myModelsLink.hidden = !person;
    saveButton.disabled = !current.model || saving !== null;
    saveAsNew.hidden = !(person && current.row && current.owner === person.id);
    saveAsNew.disabled = saveButton.disabled;
    if (person) saveSignIn.hidden = true;
  }

  const draftOf = (s: PageState): Draft => ({ text: s.text, bricks: s.bricks ? brickText(s.bricks) : null, settings: s.bricks ? s.settings : {}, name: s.name, source: s.source, sampleId: s.sampleId, row: s.row });
  const keepDraft = (): void => {
    if (!drafts) return;
    // A model from an account is kept under its person's id; other work is the signed-out draft (AC-29, D-29).
    const r = drafts.save(current.model ? draftOf(current) : null, current.owner);
    draftStatus.textContent = r === 'blocked' ? STATES.draft.error : r === 'too-large' ? STATES.draft.tooLarge : '';
    draftStatus.hidden = draftStatus.textContent === '';
  };

  /** A change: the state before goes into the History (one step for a run of typing or a stroke), then the page is drawn again. */
  const commit = (next: PageState, kind: ChangeKind, o: { fromBox?: boolean; say?: Say } = {}): void => {
    // Any change ends a running search and drops its result (section 4).
    stopSearch();
    // A stroke joins only the press that started it (R2.1-1): after a refused press or an Undo mid-drag it is its own step.
    const joins = (kind === 'type' && lastKind === 'type') || (kind === 'stroke' && (lastKind === 'paint' || lastKind === 'stroke'));
    if (!joins) history.record(current);
    lastKind = kind;
    // A new model is not the one Save was pressed for, nor the one a name was being asked for (AC-55).
    if (next.lineage !== current.lineage) {
      cancelWaiting();
      closePrompt();
    }
    current = next;
    generation += 1;
    saveWordsAfterChange();
    render(o.fromBox ?? false, o.say);
    keepDraft();
  };

  /** The page scrolls the result into view when its heading is out of view (AC-81), at once under reduced motion. */
  const bringResultIntoView = (): void => {
    const r = resultsHeading.getBoundingClientRect();
    const h = window.innerHeight || document.documentElement.clientHeight;
    if (r.top >= 0 && r.bottom <= h) return;
    resultsHeading.scrollIntoView?.({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  /** The model after an edit of it (not a new model): no tiling, no sample, no file notes. */
  const edited = (model: Model | null, text: string): PageState => ({
    ...current,
    text,
    model,
    bricks: null,
    settings: {},
    sampleId: null,
    notes: [],
    picture: null,
    name: current.model || current.text ? current.name : DEFAULT_NAME,
    source: current.model ? current.source : 'drawn',
  });

  // ---- The ways a model changes.
  /** Reads the text box: a valid text becomes the model; an invalid one leaves the model as it was, and either way the bricks go. */
  const readText = (kind: 'type' | 'apply'): void => {
    const text = textBox.value;
    if (text.trim() === '') {
      boxError = null;
      commit({ ...edited(null, ''), name: DEFAULT_NAME }, kind, { fromBox: true });
      return;
    }
    const r = parseLayerText(text);
    if (r.ok) {
      boxError = null;
      commit(edited(r.model, text), kind, { fromBox: true });
    } else {
      // What the box holds is not a model: the model stays, its bricks go (D-9).
      boxError = errorText(r.error);
      commit({ ...current, bricks: null, settings: {}, sampleId: null }, kind, { fromBox: true });
    }
  };
  textBox.addEventListener('input', () => readText('type'));
  apply.addEventListener('click', () => readText('apply'));

  function edit(next: Model, kind: 'paint' | 'stroke' | 'resize'): boolean {
    const n = filledCount(next);
    if (n > LIMITS.maxCells) {
      modelStatus.textContent = `${limitMessage('cells', n)} ${STATES.workspace.unchanged}`;
      modelStatus.classList.add('error');
      editorView.say(limitMessage('cells', n));
      return false;
    }
    boxError = null;
    if (n === 0) {
      drawSize = { w: next.w, d: next.d, h: next.h };
      commit(edited(null, ''), kind);
    } else commit(edited(next, serializeLayerText(next)), kind);
    return true;
  }

  function resize(w: number, d: number, h: number): void {
    if (!current.model) {
      drawSize = { w, d, h };
      editorView.show(emptyModel(w, d, h));
      return;
    }
    edit(resizeModel(current.model, w, d, h), 'resize');
  }

  /** Picks a sample: one change that replaces the pair with the sample and its bricks (AC-81). */
  function pickSample(s: Sample, scroll = true): void {
    const r = parseLayerText(s.text);
    if (!r.ok) return; // Every sample parses (AC-2's test); nothing to do otherwise.
    boxError = null;
    let list: Brick[] | null = null;
    try {
      list = tile(r.model);
      if (!validateTiling(r.model, list).ok) list = null;
    } catch {
      list = null;
    }
    const next: PageState = { text: s.text, model: r.model, bricks: list, name: s.name, source: 'sample', sampleId: s.id, row: null, owner: null, lineage: (lineages += 1), notes: [], picture: null, settings: {} };
    commit(next, 'pick', list ? {} : { say: () => STATES.results.error });
    track('model_made', { source: 'sample' });
    if (scroll) bringResultIntoView();
  }

  const makeBricks = async (): Promise<void> => {
    const m = current.model;
    if (!m || boxError) return;
    const gen = generation;
    resultsStatus.textContent = STATES.results.loading;
    make.disabled = true;
    await yieldToPage();
    if (gen !== generation || m !== current.model) return;
    make.disabled = false;
    let list: Brick[];
    try {
      list = tile(m);
      if (!validateTiling(m, list).ok) throw new Error('not a tiling');
    } catch {
      resultsStatus.textContent = STATES.results.error;
      return;
    }
    const made = list;
    // "Make bricks" always starts again from the greedy tiling (AC-53).
    commit({ ...current, bricks: made, settings: {} }, 'make', { say: (verdict) => madeText(made.length, formatCount, verdict) });
    track('model_made', { source: current.source });
    bringResultIntoView();
  };
  make.addEventListener('click', () => {
    pending = makeBricks();
  });

  /** "Add supports" (AC-37): one change, the model with its columns and its greedy bricks; Undo brings back both. */
  function supports(): void {
    const s = current;
    if (!s.model || !s.bricks) return;
    // The work can hold the page's thread for seconds on a slow phone at the cell limit (m3's Suggestion 4): the words
    // say so first, and the work starts after the page has painted them.
    const gen = generation;
    resultsStatus.textContent = STATES.results.supporting;
    pending = yieldToPage().then(() => {
      if (gen === generation && current === s) addSupportsNow(s);
    });
  }

  function addSupportsNow(s: PageState): void {
    if (!s.model || !s.bricks) return;
    const r = addSupports(s.model);
    if (!r.ok) {
      resultsStatus.textContent = r.error;
      return;
    }
    if (r.pieces === 0) {
      resultsStatus.textContent = doneText(s);
      return;
    }
    // A layout that is not the greedy one was made by "Improve the layout" (M4): it is replaced, and the page says so.
    const fromScratch = brickText(s.bricks) !== brickText(tileGreedy(s.model));
    const words = `${supportsText(r.cells, r.pieces)}${fromScratch ? ` ${CHECK.fromScratch}` : ''}`;
    boxError = null;
    commit({ ...edited(r.model, serializeLayerText(r.model)), bricks: r.bricks }, 'supports', { say: (verdict) => (verdict ? `${words} ${verdict}.` : words) });
    resultsHeading.focus();
    bringResultIntoView();
  }

  // ---- "Improve the layout" (AC-49, AC-50, AC-53): the search in a Web Worker.
  function showRunning(on: boolean): void {
    const hadFocus = document.activeElement === cancelButton;
    // The pressed button is about to be disabled, which would drop the focus to the page (m4's observation 1): it goes
    // to Cancel, the one action while the search runs, and comes back to "Improve the layout" after it (D-59).
    const startedHere = on && (document.activeElement === improveButton || document.activeElement === tryAnother);
    progressBox.hidden = !on;
    cancelButton.hidden = !on;
    if (startedHere) cancelButton.focus();
    improveButton.disabled = on;
    tryAnother.disabled = on;
    effortSelect.disabled = on;
    seedInput.disabled = on;
    if (!on && hadFocus) improveButton.focus();
  }

  const setProgress = (done: number, total: number): void => {
    const pct = total > 0 ? Math.floor((100 * done) / total) : 0;
    progress.setAttribute('aria-valuenow', String(pct));
    bar.style.width = `${pct}%`;
    progressText.textContent = running?.stopping ? `${improvingText(pct)} ${STATES.improve.stopping}` : improvingText(pct);
  };

  /** Ends a running search, if any: its worker is ended and its result will be dropped. */
  function stopSearch(): void {
    const r = running;
    if (!r) return;
    running = null;
    r.worker.onmessage = null;
    r.worker.onerror = null;
    try {
      r.worker.terminate();
    } catch {
      // Already gone.
    }
    showRunning(false);
  }

  const searchFailed = (r: Running): void => {
    if (running !== r) return;
    stopSearch();
    resultsStatus.textContent = STATES.improve.error;
  };

  /** The seed box as a whole number from 0 to MAX_SEED (1 when it holds anything else, an empty box too). */
  const readSeed = (): number => {
    const raw = seedInput.value.trim();
    const n = raw === '' ? Number.NaN : Math.floor(Number(raw));
    const seed = Number.isSafeInteger(n) && n >= 0 && n <= MAX_SEED ? n : 1;
    seedInput.value = String(seed);
    return seed;
  };

  function startImprove(seed: number): void {
    const s = current;
    if (!s.model || !s.bricks || running) return;
    const effort: Effort = (EFFORTS as readonly string[]).includes(effortSelect.value) ? (effortSelect.value as Effort) : 'normal';
    let worker: WorkerLike;
    try {
      worker = createWorker();
    } catch {
      resultsStatus.textContent = STATES.improve.error;
      return;
    }
    const r: Running = { worker, model: s.model, bricks: s.bricks, seed, effort, stopping: false };
    running = r;
    showRunning(true);
    setProgress(0, 1);
    resultsStatus.textContent = STATES.improve.running;
    worker.onmessage = (e) => onWorker(r, e.data);
    worker.onerror = () => searchFailed(r);
    try {
      worker.postMessage({ type: 'start', w: s.model.w, d: s.model.d, h: s.model.h, cells: s.model.cells, bricks: brickText(s.bricks), seed, effort });
    } catch {
      searchFailed(r);
    }
  }

  function onWorker(r: Running, msg: FromWorker): void {
    if (running !== r) return;
    if (msg.type === 'progress') {
      setProgress(msg.done, msg.total);
      return;
    }
    if (msg.type !== 'done') {
      searchFailed(r);
      return;
    }
    stopSearch();
    // A change while it ran has ended it already (`commit`, `restore`, "Start over" detach and end the worker), so this is the layout it ran on.
    const read = readBrickText(msg.bricks, r.model);
    if (!read.ok) {
      resultsStatus.textContent = STATES.improve.error;
      return;
    }
    const next = read.bricks;
    if (brickText(next) === brickText(r.bricks)) {
      resultsStatus.textContent = msg.stopped ? STATES.improve.stopped : STATES.improve.none;
      return;
    }
    const before = metrics(r.bricks);
    const after = metrics(next);
    const card = changeText({ bricks: before.brickCount, seams: before.alignedSeams }, { bricks: after.brickCount, seams: after.alignedSeams, verdict: checkModel(r.model, next).verdict }, formatCount);
    improved = { bricks: next, text: card };
    const words = msg.stopped ? `${STATES.improve.stopped} ${card}` : card;
    commit({ ...current, bricks: next, settings: { seed: r.seed, effort: r.effort, engine: ENGINE_VERSION } }, 'improve', { say: () => words });
    track('improved', { effort: r.effort });
  }

  improveButton.addEventListener('click', () => startImprove(readSeed()));
  tryAnother.addEventListener('click', () => {
    const was = readSeed();
    const seed = was >= MAX_SEED ? 0 : was + 1;
    seedInput.value = String(seed);
    startImprove(seed);
  });
  cancelButton.addEventListener('click', () => {
    if (!running) return;
    running.stopping = true;
    progressText.textContent = `${improvingText(Number(progress.getAttribute('aria-valuenow') ?? 0))} ${STATES.improve.stopping}`;
    try {
      running.worker.postMessage({ type: 'cancel' });
    } catch {
      searchFailed(running);
    }
  });
  // Leaving the page ends the worker.
  window.addEventListener('pagehide', () => stopSearch());

  // ---- Files: a .vox file or a picture, chosen or dropped (AC-26).
  const refuse = (sentence: string): void => {
    modelStatus.textContent = `${sentence} ${STATES.workspace.unchanged}`;
    modelStatus.classList.add('error');
  };

  const newModel = (model: Model, name: string, source: Source, notes: readonly string[], picture: PictureSource | null): void => {
    boxError = null;
    commit({ text: serializeLayerText(model), model, bricks: null, name, source, sampleId: null, row: null, owner: null, lineage: (lineages += 1), notes, picture, settings: {} }, 'file');
  };

  const openFile = async (file: FileLike): Promise<void> => {
    const gen = generation;
    fileSeq += 1;
    const seq = fileSeq;
    // A result is used only while nothing has changed and no later file was chosen, refused or not (D-33, R2.1-2).
    const stale = (): boolean => gen !== generation || seq !== fileSeq;
    modelStatus.textContent = STATES.workspace.loading;
    modelStatus.classList.remove('error');
    if (file.size > LIMITS.maxFileBytes) return refuse(limitMessage('file', file.size));
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return stale() ? undefined : refuse(NOT_A_FILE);
    }
    if (stale()) return;
    const name = nameFromFile(file.name);
    if (bytes.length >= 4 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'VOX ') {
      const r = parseVox(bytes);
      if (!r.ok) return refuse(r.error);
      return newModel(r.model, name, 'vox', r.notes, null);
    }
    if (!looksLikePicture(bytes)) return refuse(NOT_A_FILE);
    const size = checkPicture(bytes);
    if (!size.ok) return refuse(size.error);
    let decoded: DecodedPicture;
    try {
      decoded = await decodePicture(bytes, size.type);
    } catch {
      return stale() ? undefined : refuse('This picture could not be read.');
    }
    if (stale()) return;
    // Only the averaged base is kept (R2.1-5): the full-size grid is dropped when this function returns.
    const grid = pictureBase(gridFromRgba(decoded.w, decoded.h, decoded.rgba));
    const pic: PictureSource = { grid, levels: LIMITS.defaultLevels, invert: false, colour: 'picture' };
    const r = fitPictureBase(grid, pic);
    if (!r.ok) return refuse(r.error);
    newModel(r.model, name, 'picture', r.notes, pic);
  };
  const takeFile = (input: HTMLInputElement): void => {
    const f = input.files?.[0];
    input.value = '';
    if (f) pending = openFile(f);
  };
  voxInput.addEventListener('change', () => takeFile(voxInput));
  pictureInput.addEventListener('change', () => takeFile(pictureInput));
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const onDragOver = (e: DragEvent): void => {
    if (hasFiles(e)) e.preventDefault();
  };
  const onDrop = (e: DragEvent): void => {
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    e.preventDefault();
    // A dropped file is a choice like the list's own: the list closes, and the focus stays where it is (R7.1-4).
    closeStart();
    pending = openFile(f);
  };
  document.addEventListener('dragover', onDragOver);
  document.addEventListener('drop', onDrop);

  /** A change of the picture's settings makes the model again from the same pixels (and clears the bricks). */
  const pictureChanged = (): void => {
    const p = current.picture;
    if (!p) return;
    const lv = Math.max(1, Math.min(LIMITS.maxLevels, Math.floor(Number(levels.value)) || LIMITS.defaultLevels));
    const colourValue = pictureColour.value === 'picture' ? 'picture' : Number(pictureColour.value);
    const next: PictureSource = { grid: p.grid, levels: lv, invert: invert.checked, colour: colourValue };
    const r = fitPictureBase(p.grid, next);
    if (!r.ok) {
      // The controls go back to the model's own settings, so they never show a setting that was refused (R2.1-6).
      refuse(r.error);
      levels.value = String(p.levels);
      pictureColour.value = String(p.colour);
      invert.checked = p.invert;
      return;
    }
    boxError = null;
    commit({ ...current, text: serializeLayerText(r.model), model: r.model, bricks: null, settings: {}, sampleId: null, notes: r.notes, picture: next }, 'picture');
  };
  levels.addEventListener('change', pictureChanged);
  pictureColour.addEventListener('change', pictureChanged);
  invert.addEventListener('change', pictureChanged);

  drawButton.addEventListener('click', () => {
    closeStart();
    const grid = editorView.element.querySelector('canvas');
    grid?.scrollIntoView?.({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    grid?.focus();
  });

  async function copyLayerText(): Promise<void> {
    if (!current.model) {
      // Nothing to copy: the clipboard is left as it is (R2.1-9).
      editorView.say(NOTHING_TO_COPY);
      return;
    }
    const text = serializeLayerText(current.model);
    try {
      await copyText(text);
      editorView.say(COPIED);
    } catch {
      editorView.say(COPY_FAILED);
    }
  }

  // ---- Undo, Redo and "Start over".
  const restore = (s: PageState | null): void => {
    if (!s) return;
    stopSearch();
    // Undo or Redo to another model leaves the prompt and the waiting save of the model left behind (R5a.1-2), as `commit` does.
    if (s.lineage !== current.lineage) {
      cancelWaiting();
      closePrompt();
    }
    saveWordsAfterChange();
    current = s;
    lastKind = 'restore';
    boxError = null;
    generation += 1;
    render();
    keepDraft();
  };
  const undo = (): void => restore(history.undo(current));
  const redo = (): void => restore(history.redo(current));
  undoButton.addEventListener('click', undo);
  redoButton.addEventListener('click', redo);
  const onKey = (e: KeyboardEvent): void => {
    const which = isKey('undo', e) ? 'undo' : isKey('redo', e) ? 'redo' : null;
    if (which === null || isTextField(e.target)) return;
    e.preventDefault();
    if (which === 'redo') redo();
    else undo();
  };
  document.addEventListener('keydown', onKey);

  startOver.addEventListener('click', () => {
    confirmBox.hidden = false;
    startOverNo.focus();
  });
  startOverNo.addEventListener('click', () => {
    confirmBox.hidden = true;
    startOver.focus();
  });
  startOverYes.addEventListener('click', () => {
    confirmBox.hidden = true;
    stopSearch();
    boxError = null;
    // A fresh start on a shared computer: the History goes too, so Undo cannot bring the work back (D-30), and so
    // does the draft in use, a person's own included (AC-29), and a waiting save (AC-55).
    history.clear();
    if (drafts && current.owner) drafts.save(null, current.owner);
    cancelWaiting();
    closePrompt();
    saveWordsAfterChange();
    current = blank();
    lastKind = null;
    generation += 1;
    drawSize = { w: DRAW_SIZE.w, d: DRAW_SIZE.d, h: DRAW_SIZE.h };
    render();
    keepDraft();
    startOver.focus();
  });

  // ---- The draft from the last visit (AC-29).
  /** A kept draft as a state, its bricks checked against its layer text (AC-61); null when its text is not a model. */
  const stateFromDraft = (kept: { draft: Draft; owner: string | null }): { state: PageState; dropped: boolean } | null => {
    const d = kept.draft;
    const r = parseLayerText(d.text);
    if (!r.ok) return null;
    let bricks: Brick[] | null = null;
    let dropped = false;
    if (d.bricks !== null) {
      const b = readBrickText(d.bricks, r.model);
      if (b.ok) bricks = b.bricks;
      else dropped = true;
    }
    const sample = sampleOf(d.sampleId);
    const source: Source = (['sample', 'vox', 'picture', 'drawn'] as const).find((k) => k === d.source) ?? 'drawn';
    const state: PageState = {
      text: d.text,
      model: r.model,
      bricks,
      name: cutName(d.name) || DEFAULT_NAME,
      source,
      sampleId: sample && sample.text === d.text && bricks ? sample.id : null,
      row: kept.owner ? (d.row ?? null) : null,
      owner: kept.owner,
      lineage: (lineages += 1),
      notes: [],
      picture: null,
      settings: bricks ? readSettings(d.settings) : {},
    };
    return { state, dropped };
  };

  let keptText: string | undefined;
  if (drafts) {
    const kept = drafts.load(null);
    const back = kept ? stateFromDraft(kept) : null;
    if (back) {
      current = back.state;
      if (back.dropped) keptText = STATES.kept.error;
    }
    if (drafts.blocked()) {
      draftStatus.textContent = STATES.draft.error;
      draftStatus.hidden = false;
    }
  }
  /** The page as it was loaded: a person's own draft may replace it only while nothing has changed (D-69). */
  const loadedGeneration = generation;

  // ---- Save, "My models" and a change of person (milestone 5a).
  /** Rewrites the state and every state in the History (S3-2: a first Save sets its row on the states of its model). */
  function onRows(f: (st: PageState) => PageState): void {
    history.update(f);
    const next = f(current);
    if (next === current) return;
    current = next;
    keepDraft();
    renderAccount();
  }

  /**
   * The Save words after a change of the model, an Undo or Start over (M5a-O2): "Saving..." stays while a save runs,
   * and "Sign in to save this model." while its waiting save does; any other words (a result of the model before) go.
   */
  function saveWordsAfterChange(): void {
    saveStatus.textContent = saving ? STATES.save.loading : waitingAt !== null && !person ? STATES.save.signIn : '';
  }

  function closePrompt(): void {
    savePrompt.hidden = true;
    saveName.value = '';
  }

  function cancelWaiting(): void {
    waitingAt = null;
    clearWaitingSave(tabStore);
    saveSignIn.hidden = true;
  }

  function openPrompt(): void {
    savePrompt.hidden = false;
    saveName.value = cutName(current.name);
    saveName.focus();
    saveName.select();
  }

  /** What a Save writes for a state: the model and its tiling as the person sees them, with the check's numbers. */
  const fieldsOf = (st: PageState, model: Model): { voxels: string; bricks: string; settings: Flat; metrics: Flat } => {
    if (!st.bricks) return { voxels: serializeLayerText(model), bricks: '', settings: {}, metrics: {} };
    const check = shown && shown.bricks === st.bricks ? shown.check : checkModel(model, st.bricks);
    return {
      voxels: serializeLayerText(model),
      bricks: brickText(st.bricks),
      settings: st.settings,
      metrics: { bricks: st.bricks.length, pieces: check.pieces, floating: check.floating.length, hung: check.hung.length, weak: check.weak.length, stackedSeams: check.alignedSeams, verdict: check.verdict },
    };
  };

  /** Saves the state shown: over its row (`name` null), or as a new row with that name. */
  function doSave(name: string | null): void {
    const st = current;
    const who = person;
    if (!account || !who || !st.model || saving) return;
    const repo = account.repoFor(who.id);
    const era = personEra;
    const f = fieldsOf(st, st.model);
    const row = st.row;
    saveStatus.textContent = STATES.save.loading;
    const work: Promise<SavedModel> = name === null && row ? repo.update(row, f) : repo.create({ ...f, name: name ?? st.name, source: st.source });
    // Only this save's own answer frees Save: a late answer for a person who has left never frees the next one's (R5a.1-4).
    const done = (): void => {
      if (saving === p) saving = null;
    };
    const kind = name === null && row ? 'update' : 'new';
    /** True when the page shows what this save wrote: the same voxels, bricks and settings (R5a.2-2), not the same object. */
    const showsSaved = (): boolean => {
      if (!current.model) return false;
      const now = fieldsOf(current, current.model);
      return now.voxels === f.voxels && now.bricks === f.bricks && JSON.stringify(now.settings) === JSON.stringify(f.settings);
    };
    const p: Promise<void> = work.then(
      (saved) => {
        done();
        if (era !== personEra) return;
        track('saved', { kind });
        // What was saved is the state of the moment Save was pressed (R5a.1-5): the words say which.
        const sameModel = current.lineage === st.lineage;
        const unchanged = sameModel && showsSaved();
        if (sameModel) closePrompt();
        const wasOpen = st.owner === null;
        // The row is Save's target from now on, on every state of this model, Undo's included (AC-57, S3-2).
        onRows((s) => (s.lineage === st.lineage ? { ...s, row: saved.id, owner: who.id, name: saved.name } : s));
        // The model is the person's now: the signed-out draft no longer holds it (AC-58).
        if (wasOpen && drafts && current.owner === who.id) drafts.save(null, null);
        // On another model the words name the model saved, so a save that went through is never silent (M5a-O2).
        saveStatus.textContent = unchanged ? STATES.save.done : sameModel ? STATES.save.earlier : savedNamedText(saved.name);
        renderAccount();
      },
      (e: unknown) => {
        done();
        if (era !== personEra) return;
        // The failure's words are about the model saved: over another model they would be untrue (R5a.2-1).
        const sameModel = current.lineage === st.lineage;
        // Over another model the failure is named, as a success is, never silent (R5b.1-1).
        const elsewhere = (): string => saveFailedText(name ?? st.name, history.find((s) => s.lineage === st.lineage));
        if (e instanceof RepoError && e.code === 'gone') {
          onRows((s) => (s.row === row ? { ...s, row: null } : s));
          saveStatus.textContent = sameModel ? STATES.save.gone : elsewhere();
        } else if (!sameModel) saveStatus.textContent = elsewhere();
        else saveStatus.textContent = e instanceof RepoError && e.message === LIMIT_SENTENCE ? LIMIT_SENTENCE : STATES.save.error;
        renderAccount();
      },
    );
    saving = p;
    lastSave = p;
    renderAccount();
  }

  function pressSave(asNew: boolean): void {
    if (!account || !current.model) return;
    if (!person) {
      // AC-55: the page asks for a sign-in and keeps the save waiting for it (across Google's reload too).
      waitingAt = now();
      markWaitingSave(tabStore, waitingAt);
      saveStatus.textContent = STATES.save.signIn;
      saveSignIn.hidden = false;
      account.openEmailCode();
      return;
    }
    if (!asNew && current.row && current.owner === person.id) doSave(null);
    else openPrompt();
  }
  saveButton.addEventListener('click', () => pressSave(false));
  saveAsNew.addEventListener('click', () => pressSave(true));
  saveCancel.addEventListener('click', () => {
    closePrompt();
    saveButton.focus();
  });
  savePrompt.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = saveName.value.trim();
    if (!nameAllowed(name)) {
      saveStatus.textContent = STATES.save.badName;
      saveName.focus();
      return;
    }
    doSave(name);
  });

  /** "Open" in "My models": the saved tiling, after the checks of AC-61 against its voxels; false when the voxels cannot be read. */
  function openSaved(m: SavedModel): boolean {
    const who = person;
    if (!who) return false;
    const r = parseLayerText(m.voxels);
    if (!r.ok) return false;
    let bricks: Brick[] | null = null;
    let dropped = false;
    if (m.bricks !== '') {
      const b = readBrickText(m.bricks, r.model);
      if (b.ok) bricks = b.bricks;
      else dropped = true;
    }
    const name = cutName(m.name) || DEFAULT_NAME;
    boxError = null;
    commit(
      { text: m.voxels, model: r.model, bricks, name, source: m.source, sampleId: null, row: m.id, owner: who.id, lineage: (lineages += 1), notes: [], picture: null, settings: bricks ? readSettings(m.settings) : {} },
      'open',
      { say: (verdict) => (dropped ? STATES.kept.error : openedText(name, bricks ? bricks.length : null, formatCount, verdict)) },
    );
    toWorkspace();
    return true;
  }

  /**
   * Puts another state on the page outside the History (a change of person): as every other replacement of the page
   * does, it ends a running search (its result is dropped), clears the box's error and the prompt of the model left
   * (R5a.1-1).
   */
  function replacePage(next: PageState, say?: Say): void {
    stopSearch();
    boxError = null;
    lastKind = null;
    if (next.lineage !== current.lineage) closePrompt();
    current = next;
    generation += 1;
    render(false, say);
  }

  /** A change of person (AC-58): sign-out, another person, or nobody after a failed refresh. */
  function personChanged(next: Person | null): void {
    const prev = person;
    // The sign-in library repeats SIGNED_IN when a tab becomes visible: the same person changes nothing.
    if ((prev?.id ?? null) === (next?.id ?? null)) return;
    person = next;
    personEra += 1;
    adminLink.hidden = true;
    if (prev) {
      // Everything of the last person leaves the page: the list, the opened model, the prompt, the words, Undo's states.
      stopSearch();
      modelsView.clear();
      adminView.clear();
      closePrompt();
      cancelWaiting();
      saveStatus.textContent = '';
      saving = null;
      history.clear();
      lastKind = null;
      if (current.owner !== null && current.owner !== next?.id) {
        const kept = drafts?.load(next?.id ?? null);
        const back = kept ? stateFromDraft(kept) : null;
        replacePage(back ? back.state : blank(), () => STATES.person.closed);
      } else render();
    }
    if (next && account) {
      // A sign-in after nobody: "Sign in to save this model." has been answered (R5a.1-8).
      if (!prev) saveStatus.textContent = '';
      // The "Admin" link, for an admin only (AC-65); an answer for a person who has left is dropped.
      const era = personEra;
      account
        .adminFor(next.id)
        .isAdmin()
        .then(
          (yes) => {
            if (era === personEra) adminLink.hidden = !yes;
          },
          () => undefined,
        );
      if (!touched.has(next.id)) {
        touched.add(next.id);
        void account
          .repoFor(next.id)
          .touchVisit()
          .catch(() => undefined);
      }
      if (!prev) {
        if (waitingStillFresh(waitingAt, now()) && current.model) {
          // The first sign-in within 10 minutes of a Save pressed signed out: the save goes on (AC-55).
          cancelWaiting();
          openPrompt();
        } else if (drafts && (generation === loadedGeneration || !current.model)) {
          // Nothing changed since the page loaded, or the editor is empty: this person's own draft comes back when it is
          // the newer (AC-29), so a failed refresh hides it and the same person's next sign-in brings it back.
          const kept = drafts.load(next.id);
          const back = kept && kept.owner === next.id ? stateFromDraft(kept) : null;
          if (back) replacePage(back.state, back.dropped ? () => STATES.kept.error : undefined);
        }
      }
    }
    renderAccount();
    showRoute();
  }

  // ---- Routes (SPEC section 4): in the hash, so the page path is always `/`.
  function showRoute(): void {
    // `#/sample/<name>` (SPEC section 4, AC-68): the sample is picked, as a click on it would, and the address becomes
    // `#/`, so a reload or a later change of person keeps the work rather than picking the sample again.
    const sampleRoute = /^#\/sample\/([a-z0-9-]{1,40})$/.exec(window.location.hash);
    if (sampleRoute) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}#/`);
      const s = sampleOf(sampleRoute[1]);
      if (s) pickSample(s, false);
    }
    const hash = window.location.hash;
    const code = /^#\/s\/(.*)$/.exec(hash)?.[1] ?? null;
    const screen = hash === '#/models' ? 'models' : hash === '#/admin' ? 'admin' : hash === '#/about' ? 'about' : code !== null ? 'shared' : 'workspace';
    promise.hidden = screen !== 'workspace';
    workspace.hidden = screen !== 'workspace';
    modelsView.element.hidden = screen !== 'models';
    adminView.element.hidden = screen !== 'admin';
    aboutView.hidden = screen !== 'about';
    sharedView.element.hidden = screen !== 'shared';
    if (screen === 'models') modelsView.load();
    if (screen === 'admin') adminView.load();
    if (code !== null) sharedView.show(code);
    else sharedView.clear();
  }

  /** "Open a copy" on a shared page (AC-60): the voxels and the shared tiling in the editor as a new model, not saved. */
  function openCopy(p: SharedPayload): void {
    boxError = null;
    commit(
      { text: p.text, model: p.model, bricks: p.bricks, name: cutName(p.name) || DEFAULT_NAME, source: 'drawn', sampleId: null, row: null, owner: null, lineage: (lineages += 1), notes: [], picture: null, settings: readSettings(p.settings) },
      'open',
      { say: (verdict) => openedText(p.name, p.bricks.length, formatCount, verdict) },
    );
    toWorkspace();
  }

  /**
   * To the workspace with the model just opened (M5a-O3): the screen is shown at once rather than on the hash's
   * event, and the focus goes to the results' heading, so a keyboard or screen-reader user is not left at the top of
   * a page whose list just disappeared; the status beside the heading says what was opened.
   */
  function toWorkspace(): void {
    window.location.hash = '#/';
    showRoute();
    resultsHeading.focus();
  }
  window.addEventListener('hashchange', showRoute);

  render(false, keptText === undefined ? undefined : () => keptText as string);
  showRoute();
  account?.onPerson((p) => personChanged(p));

  return {
    state: () => ({ model: current.model, bricks: current.bricks, name: current.name }),
    page: () => current,
    history: () => history.sizes(),
    settled: () => pending,
    turnSettled: () => turnPending,
    turnView: () => turn,
    improving: () => running !== null,
    person: () => person,
    models: () => modelsView,
    saved: () => lastSave,
  };
}
