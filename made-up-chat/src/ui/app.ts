// The page around the picture: look, examples, settings, messages, AI replies, the preview and the main button. It keeps
// the sketch's order and arrangement (SPEC, "Starting point"). Nothing typed or chosen is stored; the chat and the note
// leave the device only when the person asks for AI replies, and then only to Anthropic (src/ai.ts). The person's own
// key is kept in this browser until "Forget my key".
import {
  EXAMPLE_NAMES,
  KIND_NAMES,
  LOOKS,
  LOOK_ORDER,
  MAX_MESSAGES,
  MAX_TEXT,
  applyExample,
  defaultChat,
  describe,
  drawnIn,
  kindsFor,
  newMessageAfter,
  placeReply,
  type Chat,
  type ClockIcon,
  type ExampleName,
  type Kind,
  type Look,
  type Photo,
} from '../chat';
import { askOwnKey, browserStorage, isMemoryStorage, type Outcome } from '../ai';
import { BotCheck, FREE_REPLIES_ON, askFree, turnstileLoader } from '../free';
import { FILE_NAME, bufferOf, makePng, saveWay, type Device, type SaveWay } from '../export';
import { browserPhotoDeps, decodePhoto } from '../photo';
import { isApple } from '../render/common';
import { SCREEN_H, drawPicture, type Plan } from '../render/picture';
import { el } from './dom';
import { repliesPanel } from './replies';
import type { ReplyInput } from '../replies';

export const TEXT = {
  loading: 'Loading fonts…',
  fontsFailed: 'Some fonts did not load, so the picture may look different.',
  tryAgain: 'Try again',
  pngFailed: 'The picture could not be made. Try again.',
  tooLong: 'This chat is too long for one picture. Turn off Show the whole chat, or delete some messages.',
  badPhoto: 'That file is not a picture this browser can read.',
  empty: 'Add a message to start.',
  full: `A chat holds at most ${MAX_MESSAGES} messages.`,
  replace: 'Replace the chat you have typed?',
  hold: 'Press and hold the picture to save it.',
  hint: 'Press the picture to see it large.',
  zoom: 'See the picture large',
  large: 'The picture, large',
  close: 'Close',
  // AC-25 replaces AC-16's sentence now that replies can be asked for.
  privacy: 'What you type stays on your device unless you ask for AI replies. The photo you choose never leaves it. Visits are counted without cookies.',
  notShown: 'not shown in this look',
  share: 'Share picture',
  save: 'Save picture',
} as const;

export interface AppDeps {
  /** Loads the 12 faces; resolves true when all loaded. Called again by "Try again". */
  loadFonts(): Promise<boolean>;
  /** Decodes a chosen file into something the canvas can draw; rejects when it is not a readable picture. */
  decodePhoto(file: File): Promise<Photo>;
  device: Device;
  /** `navigator.share`, bound; called synchronously from the press. */
  share?: (data: { files: File[] }) => Promise<void>;
  confirm(message: string): boolean;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  /** Starts a download of the given address (an anchor with `download`). */
  download(url: string, name: string): void;
  track(name: string, props: Record<string, string>): void;
  apple: boolean;
  /** Milliseconds, for the share's grace period. */
  now(): number;
  /** This browser's localStorage: the own key is kept there (AC-21). */
  storage: Storage;
  /** One request for replies with the person's own key (AC-22). */
  askReplies(key: string, input: ReplyInput, signal: AbortSignal): Promise<Outcome>;
  /** Calls back when another tab changes localStorage. */
  onStorage(listener: () => void): void;
  /** One free request (AC-26); only in a build with `VITE_FREE_REPLIES=on`. */
  askFree?(input: ReplyInput, signal: AbortSignal, box: HTMLElement): Promise<Outcome>;
}

/** The free path for this page: one bot check, made in the panel's box on the first free press (AC-26). */
export function freeReplies(doc: Document, doFetch?: typeof fetch): NonNullable<AppDeps['askFree']> {
  const load = turnstileLoader(doc);
  let check: BotCheck | null = null;
  return (input, signal, box) => {
    check ??= new BotCheck(box, load);
    return askFree(input, signal, { check, ...(doFetch ? { fetch: doFetch } : {}) });
  };
}

export interface App {
  readonly state: Chat;
  /** The last plan drawn: size, scale and whether the chat was too long. */
  readonly plan: Plan | null;
  readonly canvas: HTMLCanvasElement;
  /** Resolves when the first font load has settled. */
  readonly fontsReady: Promise<void>;
}

export function defaultDeps(win: Window): AppDeps {
  const nav = win.navigator;
  return {
    loadFonts: () => Promise.resolve(true),
    decodePhoto: (file) => decodePhoto(file, browserPhotoDeps(win)),
    device: { touchFirst: false, canShareFiles: false },
    share: typeof nav.share === 'function' ? (data) => nav.share(data) : undefined,
    confirm: (m) => win.confirm(m),
    createUrl: (b) => URL.createObjectURL(b),
    revokeUrl: (u) => URL.revokeObjectURL(u),
    download: (url, name) => {
      const a = el('a', { href: url, download: name });
      a.click();
    },
    track: (name, props) => win.hintwise?.track?.(name, props),
    apple: isApple(nav),
    now: () => Date.now(),
    storage: browserStorage(win),
    askReplies: (key, input, signal) => askOwnKey(key, input, signal),
    onStorage: (listener) => win.addEventListener('storage', listener),
    // AC-26: without the build switch there is no free path at all.
    ...(FREE_REPLIES_ON ? { askFree: freeReplies(win.document) } : {}),
  };
}

/** Grows a message box to show all its text (on a phone the boxes are narrow). */
function fit(t: HTMLTextAreaElement): void {
  t.style.height = 'auto';
  if (t.scrollHeight > 0) t.style.height = `${t.scrollHeight + 2}px`;
}

/** The person cancelled the share sheet. */
const isAbort = (e: unknown): boolean => e instanceof Error && e.name === 'AbortError';
/** Another share was still open. */
const isBusy = (e: unknown): boolean => e instanceof Error && e.name === 'InvalidStateError';

/** How long after a share call a further press counts as the same tap (R1.1-3, R1.2-4). */
export const SHARE_GRACE_MS = 2000;

export function mount(root: HTMLElement, given: Partial<AppDeps> = {}): App {
  const deps: AppDeps = { ...defaultDeps(window), ...given };
  const way: SaveWay = saveWay(deps.device);
  const touchFirst = deps.device.touchFirst;

  const st = defaultChat();
  applyExample(st, 'Laptop');
  let dirty = false;
  let plan: Plan | null = null;
  let fonts: 'loading' | 'ok' | 'failed' = 'loading';
  let pngFailed = false;
  let lastUrl: string | null = null;
  let sharing = false;
  let sharedAt = 0;
  let photoSeq = 0;
  /** Raised by every redraw: a share that fails after the picture changed shows nothing (R1.3-2). */
  let drawSeq = 0;
  /** The "Remove photo" button on the page now: the settings are rebuilt at every change of look (R1.3-3). */
  let removePhoto: HTMLButtonElement | null = null;

  // ---- The preview ----
  // A press on the picture shows it large (D-61). The button lies under the canvas, at its size: a keyboard and a screen
  // reader use it, and the canvas on top hands its presses to it. So the chat's text stays the name of an image of its
  // own (inside a button it would be lost), and a right click still reaches the canvas ("Save image as", "Copy image").
  const zoom = el('button', { type: 'button', class: 'zoom', 'aria-label': TEXT.zoom, 'aria-haspopup': 'dialog', onclick: openLarge });
  const canvas = el('canvas', { role: 'img', 'aria-label': 'Preview', onclick: () => zoom.click() });
  const hint = el('p', { class: 'tip' }, TEXT.hint);
  const loadingLine = el('p', {}, TEXT.loading);
  const fontsLine = el('p', { hidden: true }, TEXT.fontsFailed, ' ', el('button', { type: 'button', onclick: () => void loadFonts() }, TEXT.tryAgain));
  const tooLongLine = el('p', { hidden: true }, TEXT.tooLong);
  const pngLine = el('p', { hidden: true }, TEXT.pngFailed);
  const status = el('div', { class: 'status', role: 'status' }, loadingLine, fontsLine, tooLongLine, pngLine);
  const main = el('button', { type: 'button', class: 'pri', onclick: press }, way == 'share' ? TEXT.share : TEXT.save);
  const holdImg = el('img', { alt: 'The chat picture. Press and hold it to save it.' });
  const holdLink = el('a', { class: 'btn', download: FILE_NAME, href: '#' }, 'Download the picture');
  const hold = el('div', { class: 'hold', hidden: true }, el('p', {}, TEXT.hold), holdImg, holdLink);
  // The frame says whether the picture is a whole chat taller than one screen: on a phone only a picture of one screen
  // is kept short enough for the main button to show with it; a taller whole chat keeps the column's width and the page
  // scrolls (R4.1-1, R4.2-1, D-59).
  const frame = el('div', { class: 'frame' }, zoom, canvas);
  const preview = el(
    'section',
    { class: 'pv', 'aria-label': 'Picture' },
    frame,
    status,
    el('div', { class: 'row' }, main, hint),
    hold,
    el('p', { class: 'note' }, TEXT.privacy),
  );

  // The browser's own modal dialog: Escape closes it, the focus stays in it and the page behind is inert. Any press in it
  // that is not on the picture closes it, the one on "Close" too.
  const largeImg = el('img');
  const large = el(
    'dialog',
    {
      class: 'large',
      'aria-label': TEXT.large,
      onclick: (e) => {
        if (e.target !== largeImg) large.close();
      },
      onclose: closedLarge,
    },
    el('div', { class: 'bar' }, el('button', { type: 'button' }, TEXT.close)),
    largeImg,
  );
  let largeUrl: string | null = null;

  // ---- The editor ----
  const looks = el('div', { class: 'seg', role: 'group', 'aria-label': 'Look' });
  const lookButtons = new Map<Look, HTMLButtonElement>();
  for (const k of LOOK_ORDER) {
    const b = el('button', { type: 'button', onclick: () => chooseLook(k) }, LOOKS[k]);
    lookButtons.set(k, b);
    looks.append(b);
  }
  const examples = el(
    'div',
    { class: 'row' },
    el('span', { id: 'ex-label' }, 'Start from an example:'),
    el(
      'span',
      { class: 'seg', role: 'group', 'aria-labelledby': 'ex-label' },
      ...EXAMPLE_NAMES.map((n) => el('button', { type: 'button', onclick: () => loadExample(n) }, n)),
      el('button', { type: 'button', onclick: newChat }, 'New chat'),
    ),
  );
  const opts = el('div', { class: 'row opts' });
  const msgs = el('ol', { class: 'msgs', 'aria-label': 'Messages' });
  const empty = el('p', { class: 'empty' }, TEXT.empty);
  const add = el('button', { type: 'button', onclick: () => addAt(st.m.length) }, 'Add a message');
  const fullNote = el('p', { class: 'note', hidden: true }, TEXT.full);
  const ai = repliesPanel(
    {
      chat: () => st,
      use: (text) => {
        const at = placeReply(st, text);
        if (at < 0) return false;
        dirty = true;
        renderMessages();
        redraw();
        msgs.querySelectorAll('textarea')[at]?.focus();
        return true;
      },
    },
    { storage: deps.storage, askReplies: deps.askReplies, onStorage: deps.onStorage, keyForVisitOnly: isMemoryStorage(deps.storage), askFree: deps.askFree },
  );
  const editor = el(
    'section',
    { class: 'ed', 'aria-label': 'Chat' },
    looks,
    examples,
    opts,
    el('h2', {}, 'Messages'),
    empty,
    msgs,
    el('div', { class: 'row' }, add),
    fullNote,
    ai.element,
  );
  root.replaceChildren(el('div', { class: 'layout' }, preview, editor), large);

  // ---- Drawing ----
  function redraw(): void {
    plan = drawPicture(canvas, st, deps.apple);
    // Only a picture taller than one screen is the whole chat here: a chat that fits one screen is drawn at SCREEN_H,
    // the same picture as the screen-size view, and keeps its cap (R4.2-1); a chat too long is drawn at SCREEN_H too.
    frame.classList.toggle('whole', st.full && plan.H > SCREEN_H);
    drawSeq++;
    canvas.setAttribute('aria-label', describe(st));
    hold.hidden = true;
    renderStatus();
    // A photo or the fonts can arrive while the picture is open large.
    if (large.open && !showLarge()) large.close();
    ai.update();
  }

  function renderStatus(): void {
    loadingLine.hidden = fonts != 'loading';
    fontsLine.hidden = fonts != 'failed';
    tooLongLine.hidden = !plan?.tooLong;
    pngLine.hidden = !pngFailed;
    main.disabled = fonts == 'loading' || !!plan?.tooLong;
    // Only a picture that can be saved is shown large.
    zoom.disabled = main.disabled;
    hint.hidden = !!plan?.tooLong;
  }

  function changed(): void {
    dirty = true;
    redraw();
  }

  // ---- Save and share ----
  function setUrl(bytes: Uint8Array): string {
    if (lastUrl) deps.revokeUrl(lastUrl);
    lastUrl = deps.createUrl(new Blob([bufferOf(bytes)], { type: 'image/png' }));
    return lastUrl;
  }

  /** The picture's file as it is drawn now, or null when it cannot be made, which the page then says. */
  function png(): Uint8Array | null {
    let bytes: Uint8Array | null = null;
    try {
      bytes = makePng(canvas);
    } catch {
      // Said below.
    }
    if (pngFailed !== !bytes) {
      pngFailed = !bytes;
      renderStatus();
    }
    return bytes;
  }

  /** Puts the file that would be saved now in the large view, at an address of its own: the picture to press and hold
   * keeps its address. Draws nothing, so a share under way is not touched (`drawSeq`). */
  function showLarge(): boolean {
    const bytes = png();
    if (!bytes) return false;
    if (largeUrl) deps.revokeUrl(largeUrl);
    largeUrl = deps.createUrl(new Blob([bufferOf(bytes)], { type: 'image/png' }));
    largeImg.width = canvas.width;
    largeImg.height = canvas.height;
    largeImg.alt = describe(st);
    largeImg.src = largeUrl;
    return true;
  }

  function openLarge(): void {
    if (!showLarge()) return;
    document.documentElement.classList.add('still');
    large.showModal();
    large.scrollTop = 0;
  }

  function closedLarge(): void {
    document.documentElement.classList.remove('still');
    if (largeUrl) deps.revokeUrl(largeUrl);
    largeUrl = null;
    largeImg.removeAttribute('src');
    zoom.focus({ preventScroll: true });
  }

  function showHold(bytes: Uint8Array): void {
    const url = setUrl(bytes);
    holdImg.src = url;
    holdLink.href = url;
    hold.hidden = false;
    holdLink.focus();
    deps.track('picture', { look: st.skin, way: 'hold' });
  }

  function press(): void {
    // A share sheet is still open (or about to open): a second press would make share() reject with InvalidStateError
    // and show the fallback under the sheet (R1.1-3).
    // A press soon after the share call is a double tap: ignore it. Later, a share still pending may never settle
    // (reported of some web views), so the press offers the picture to press and hold instead of doing nothing
    // (R1.2-4).
    const pending = sharing && deps.now() - sharedAt < SHARE_GRACE_MS;
    if (pending) return;
    // Draw the current state first, so the file is never behind the last edit (S2-1). Nothing is awaited between the
    // press and navigator.share: the file is made synchronously (AC-14).
    redraw();
    const bytes = png();
    if (!bytes) return;
    if (sharing) {
      showHold(bytes);
      return;
    }
    if (way == 'share' && deps.share) {
      const file = new File([bufferOf(bytes)], FILE_NAME, { type: 'image/png' });
      let shared: Promise<void>;
      try {
        shared = deps.share({ files: [file] });
      } catch {
        showHold(bytes);
        return;
      }
      sharing = true;
      sharedAt = deps.now();
      const mine = sharedAt;
      const drawn = drawSeq;
      shared
        .then(
          () => deps.track('picture', { look: st.skin, way: 'share' }),
          (e: unknown) => {
            // Cancelled: nothing to say. Another share open (InvalidStateError): quiet only within the grace.
            if (isAbort(e) || (isBusy(e) && deps.now() - mine < SHARE_GRACE_MS)) return;
            // The picture changed since this press (an edit, or a later press that offered the picture to hold): these
            // bytes are behind it, so show nothing; the next press makes the current picture (R1.3-2).
            if (drawSeq !== drawn || !hold.hidden) return;
            showHold(bytes);
          },
        )
        .finally(() => {
          sharing = false;
        });
    } else if (way == 'download') {
      deps.download(setUrl(bytes), FILE_NAME);
      deps.track('picture', { look: st.skin, way: 'download' });
    } else showHold(bytes);
  }

  // ---- Fonts ----
  function loadFonts(): Promise<void> {
    fonts = 'loading';
    renderStatus();
    return deps.loadFonts().then(
      (ok) => {
        fonts = ok ? 'ok' : 'failed';
        redraw();
      },
      () => {
        fonts = 'failed';
        redraw();
      },
    );
  }

  // ---- Looks, examples, settings ----
  function chooseLook(k: Look): void {
    st.skin = k;
    renderAll();
    lookButtons.get(k)?.focus();
  }

  function replaceOk(): boolean {
    return !dirty || deps.confirm(TEXT.replace);
  }

  function loadExample(n: ExampleName): void {
    if (!replaceOk()) return;
    applyExample(st, n);
    dirty = false;
    ai.reset();
    renderAll();
  }

  function newChat(): void {
    if (!replaceOk()) return;
    st.m = [];
    dirty = false;
    ai.reset();
    renderAll();
  }

  type TextKey = 'title' | 'model' | 'ago' | 'clock' | 'name' | 'sub';
  type NumKey = 'tabs' | 'ring' | 'sig' | 'bat';
  type BoolKey = 'dark' | 'full' | 'mark';
  const MARKS_CHANGE: readonly TextKey[] = ['title', 'name'];

  function textField(k: TextKey, label: string): HTMLLabelElement {
    const i = el('input', {
      type: 'text',
      autocomplete: 'off',
      oninput: () => {
        st[k] = i.value;
        if (MARKS_CHANGE.includes(k)) changed();
        else redraw();
      },
    });
    i.value = st[k];
    return el('label', { class: 'f' }, label, i);
  }

  function numField(k: NumKey, label: string, max: number): HTMLLabelElement {
    const i = el('input', {
      type: 'number',
      inputmode: 'numeric',
      min: 0,
      max,
      oninput: () => {
        st[k] = Number(i.value);
        redraw();
      },
    });
    i.value = String(st[k]);
    return el('label', { class: 'f' }, label, i);
  }

  function check(k: BoolKey, label: string): HTMLLabelElement {
    const i = el('input', {
      type: 'checkbox',
      onchange: () => {
        st[k] = i.checked;
        redraw();
      },
    });
    i.checked = st[k];
    return el('label', { class: 'c' }, i, label);
  }

  const photoError = el('p', { class: 'error', role: 'alert' });
  function photoField(): HTMLElement {
    const file = el('input', { type: 'file', accept: 'image/*' });
    const remove = el('button', { type: 'button', disabled: !st.photo }, 'Remove photo');
    removePhoto = remove;
    file.addEventListener('change', () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      // Only the latest choice counts: a decode that ends after "Remove photo" or a newer choice is dropped (R1.2-3).
      const id = ++photoSeq;
      deps.decodePhoto(f).then(
        (p) => {
          if (id !== photoSeq) return;
          st.photo = p;
          photoError.textContent = '';
          // The field may have been rebuilt since the choice (a change of look): enable the button shown now (R1.3-3).
          if (removePhoto) removePhoto.disabled = false;
          redraw();
        },
        () => {
          if (id !== photoSeq) return;
          photoError.textContent = TEXT.badPhoto;
        },
      );
    });
    remove.addEventListener('click', () => {
      photoSeq++;
      st.photo = null;
      photoError.textContent = '';
      remove.disabled = true;
      file.focus();
      redraw();
    });
    return el('div', { class: 'photo' }, el('label', { class: 'f' }, 'Photo', file), remove, photoError);
  }

  function renderSettings(): void {
    const icon = el('select', {
      onchange: () => {
        st.icon = icon.value as ClockIcon;
        redraw();
      },
    });
    for (const [v, n] of [
      ['none', 'None'],
      ['silent', 'Silent'],
      ['location', 'Location'],
    ] as const)
      icon.append(el('option', { value: v }, n));
    icon.value = st.icon;
    const own =
      st.skin == 'whatsapp'
        ? [textField('name', 'Name'), textField('sub', 'Line under the name'), photoField()]
        : st.skin == 'code'
          ? [textField('title', 'Title'), numField('ring', 'Number in the ring', 100)]
          : [textField('title', 'Title'), textField('model', 'Model name'), textField('ago', 'Beside each question'), numField('tabs', 'Open tabs', 100)];
    opts.replaceChildren(
      ...own,
      textField('clock', 'Phone clock'),
      el('label', { class: 'f' }, 'Beside the clock', icon),
      numField('sig', 'Signal bars', 4),
      numField('bat', 'Battery %', 100),
      check('dark', 'Dark picture'),
      check('full', 'Show the whole chat'),
      check('mark', '“Made-up chat” under the picture'),
    );
  }

  // ---- Messages ----
  function addAt(i: number): void {
    if (st.m.length >= MAX_MESSAGES) return;
    st.m.splice(i, 0, newMessageAfter(st, i));
    dirty = true;
    renderMessages();
    redraw();
    msgs.querySelectorAll('textarea')[i]?.focus();
  }

  function renderMessages(): void {
    const look = st.skin;
    const kinds = kindsFor(look);
    msgs.replaceChildren(
      ...st.m.map((m, i) => {
        const n = i + 1;
        const shown = drawnIn(look, m.kind);
        const kind = el('select', {
          'aria-label': `Kind of message ${n}`,
          onchange: () => {
            m.kind = kind.value as Kind;
            dirty = true;
            renderMessages();
            redraw();
            msgs.querySelectorAll('select')[i]?.focus();
          },
        });
        for (const [v, label] of kinds) kind.append(el('option', { value: v }, label));
        if (!kinds.some(([v]) => v == m.kind)) kind.append(el('option', { value: m.kind }, `${KIND_NAMES[m.kind]} (${TEXT.notShown})`));
        kind.value = m.kind;
        const noteId = `off-${n}`;
        const text = el('textarea', {
          'aria-label': `Message ${n}`,
          maxlength: MAX_TEXT,
          rows: Math.min(5, Math.ceil((m.text.length + 1) / 40)),
          'aria-describedby': shown ? undefined : noteId,
          oninput: () => {
            m.text = text.value;
            fit(text);
            changed();
          },
          onkeydown: (e: Event) => {
            const k = e as KeyboardEvent;
            // On a touch-first device Enter makes a new line (S2-5); elsewhere Enter adds a message after this one.
            // keyCode 229: Safari ends an input method's composition before this keydown, with isComposing false
            // (R1.1-5).
            if (k.key == 'Enter' && !k.shiftKey && !k.isComposing && k.keyCode !== 229 && !touchFirst) {
              k.preventDefault();
              addAt(i + 1);
            }
          },
        });
        text.value = m.text;
        const tools = el('div', { class: 't' });
        if (look == 'whatsapp' && (m.kind == 'me' || m.kind == 'them')) {
          const time = el('input', {
            type: 'text',
            autocomplete: 'off',
            'aria-label': `Time of message ${n}`,
            oninput: () => {
              m.time = time.value;
              changed();
            },
          });
          time.value = m.time;
          const reaction = el('input', {
            type: 'text',
            autocomplete: 'off',
            class: 'e',
            placeholder: '☺',
            'aria-label': `Emoji reaction to message ${n}`,
            oninput: () => {
              m.reaction = reaction.value.trim();
              changed();
            },
          });
          reaction.value = m.reaction;
          tools.append(time, reaction);
        }
        const up = el(
          'button',
          {
            type: 'button',
            'aria-label': `Move message ${n} up`,
            disabled: i == 0,
            onclick: () => {
              st.m.splice(i - 1, 0, st.m.splice(i, 1)[0]);
              dirty = true;
              renderMessages();
              redraw();
              const row = msgs.children[i - 1];
              const target = i - 1 > 0 ? row?.querySelector<HTMLElement>('button[aria-label$=" up"]') : row?.querySelector('textarea');
              target?.focus();
            },
          },
          '↑',
        );
        const del = el(
          'button',
          {
            type: 'button',
            'aria-label': `Delete message ${n}`,
            onclick: () => {
              st.m.splice(i, 1);
              dirty = true;
              renderMessages();
              redraw();
              (msgs.querySelectorAll('textarea')[i] ?? add).focus();
            },
          },
          '×',
        );
        tools.append(up, del);
        const row = el('li', { class: shown ? 'm' : 'm off' }, kind, text, tools);
        if (!shown) row.append(el('p', { class: 'off-note', id: noteId }, TEXT.notShown));
        return row;
      }),
    );
    msgs.querySelectorAll('textarea').forEach(fit);
    empty.hidden = st.m.length > 0;
    const full = st.m.length >= MAX_MESSAGES;
    add.disabled = full;
    fullNote.hidden = !full;
  }

  function renderAll(): void {
    for (const [k, b] of lookButtons) b.setAttribute('aria-pressed', String(st.skin == k));
    renderSettings();
    renderMessages();
    redraw();
  }

  renderAll();
  const fontsReady = loadFonts();

  return {
    state: st,
    get plan() {
      return plan;
    },
    canvas,
    fontsReady,
  };
}
