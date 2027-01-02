// @vitest-environment jsdom
// The page around the picture, under jsdom with a recording canvas: AC-3 to AC-19 as far as the DOM shows them.
// Pixels, real fonts, real files and the real share and download are checked in Playwright (e2e/).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEY_MAX, browserStorage, type Outcome } from '../src/ai';
import type { Photo } from '../src/chat';
import { pngChunks } from '../src/export';
import { replyInput, type ReplyInput } from '../src/replies';
import { SHARE_GRACE_MS, TEXT, defaultDeps, mount, type App, type AppDeps } from '../src/ui/app';
import { AI_TEXT, WHY_TEXT, capText } from '../src/ui/replies';
import { FakeContext, dataUrlOf, installPath2D, pngBytes } from './fake-canvas';

const contexts = new WeakMap<HTMLCanvasElement, FakeContext>();
let dataUrl: () => string = () => dataUrlOf(pngBytes(['tEXt']));
/** The app's clock, moved by the tests (the share's grace period). */
let clock = 1_000_000;

beforeAll(() => {
  installPath2D();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let c = contexts.get(this);
    if (!c) contexts.set(this, (c = new FakeContext()));
    return c as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext'];
  HTMLCanvasElement.prototype.toDataURL = function () {
    return dataUrl();
  };
  // Resizing a canvas clears it: forget what the fake context recorded.
  const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')!;
  Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
    ...width,
    set(this: HTMLCanvasElement, v: number) {
      const c = contexts.get(this);
      if (c) c.calls = [];
      width.set!.call(this, v);
    },
  });
});

const bytesOf = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(blob);
  });

interface Harness {
  app: App;
  deps: AppDeps;
  root: HTMLElement;
  texts(): string[];
  button(name: string): HTMLButtonElement;
  field(label: string): HTMLInputElement | HTMLSelectElement;
  boxes(): HTMLTextAreaElement[];
  main(): HTMLButtonElement;
  status(): string;
}

function setup(over: Partial<AppDeps> = {}): Harness {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const deps: AppDeps = {
    loadFonts: vi.fn(() => Promise.resolve(true)),
    decodePhoto: vi.fn(() => Promise.resolve({ width: 10, height: 10 } as unknown as Photo)),
    device: { touchFirst: false, canShareFiles: false },
    share: vi.fn(() => Promise.resolve()),
    confirm: vi.fn(() => true),
    createUrl: vi.fn(() => 'blob:picture'),
    revokeUrl: vi.fn(),
    download: vi.fn(),
    track: vi.fn(),
    apple: false,
    now: () => clock,
    storage: localStorage,
    askReplies: vi.fn(() => new Promise<Outcome>(() => {})),
    onStorage: vi.fn(),
    ...over,
  };
  const app = mount(root, deps);
  const ctx = () => contexts.get(app.canvas)!;
  return {
    app,
    deps,
    root,
    texts: () => ctx().texts(),
    button: (name) => {
      const b = [...root.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent) == name);
      if (!b) throw new Error(`no button ${name}`);
      return b;
    },
    field: (label) => {
      const l = [...root.querySelectorAll('label')].find((x) => x.textContent?.startsWith(label));
      const f = l?.querySelector('input, select');
      if (!f) throw new Error(`no field ${label}`);
      return f as HTMLInputElement;
    },
    boxes: () => [...root.querySelectorAll('textarea')],
    main: () => root.querySelector('button.pri') as HTMLButtonElement,
    status: () =>
      [...root.querySelectorAll('.status p')]
        .filter((p) => !(p as HTMLElement).hidden)
        .map((p) => p.textContent)
        .join(' | '),
  };
}

const type = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement || (el as HTMLInputElement).type == 'checkbox' ? 'change' : 'input'));
};
const key = (el: HTMLElement, k: string, shift = false) => {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  return e;
};
const labels = (root: HTMLElement) => [...root.querySelectorAll('.opts label')].map((l) => l.childNodes[0].textContent?.trim() || l.textContent?.trim());

let h: Harness;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  dataUrl = () => dataUrlOf(pngBytes(['tEXt']));
  h = setup();
  await h.app.fontsReady;
});
afterEach(() => vi.restoreAllMocks());

describe('AC-4: the first visit', () => {
  it('loads the example "Laptop" in the browser look, dark, with the line on', () => {
    expect(h.app.state).toMatchObject({ skin: 'web', dark: true, mark: true, title: 'Laptop security' });
    expect(h.button('Claude in a browser').getAttribute('aria-pressed')).toBe('true');
    expect(h.boxes().map((b) => b.value)[0]).toBe('Make my laptop more secure.');
    expect(h.texts()).toContain('Made-up chat');
  });

  it('the example buttons load their examples, with their looks', () => {
    h.button('Mum').click();
    expect(h.app.state.skin).toBe('whatsapp');
    expect(h.button('WhatsApp').getAttribute('aria-pressed')).toBe('true');
    expect(h.boxes()[1].value).toBe('How do I turn off the computer');
    h.button('Bug').click();
    expect(h.app.state.skin).toBe('code');
    expect(h.boxes()[1].value).toBe('Ran 1 command, deleted a file');
    expect(h.deps.confirm).not.toHaveBeenCalled();
  });
});

describe('AC-3: choosing a look', () => {
  it('presses that button alone, redraws in that look, keeps the messages and shows that look\'s fields', () => {
    const before = h.boxes().map((b) => b.value);
    h.button('WhatsApp').click();
    expect([...h.root.querySelectorAll('[aria-label="Look"] button')].map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect(h.boxes().map((b) => b.value)).toEqual(before);
    expect(h.texts()).toContain('Mum');
    const common = ['Phone clock', 'Beside the clock', 'Signal bars', 'Battery %', 'Dark picture', 'Show the whole chat', '“Made-up chat” under the picture'];
    expect(labels(h.root)).toEqual(['Name', 'Line under the name', 'Photo', ...common]);
    expect(document.activeElement).toBe(h.button('WhatsApp'));
    h.button('Claude app, Code tab').click();
    expect(labels(h.root)).toEqual(['Title', 'Number in the ring', ...common]);
    expect(h.texts()).toContain('Type / for commands');
    h.button('Claude in a browser').click();
    expect(labels(h.root)).toEqual(['Title', 'Model name', 'Beside each question', 'Open tabs', ...common]);
    expect([...(h.field('Beside the clock') as HTMLSelectElement).options].map((o) => o.text)).toEqual(['None', 'Silent', 'Location']);
  });
});

describe('AC-5: writing both sides', () => {
  it('typing changes the picture at once', () => {
    type(h.boxes()[0], 'Typed just now');
    expect(h.app.state.m[0].text).toBe('Typed just now');
    expect(h.texts().join(' ')).toContain('Typed');
  });

  it('"Add a message" adds the other side from the one above, and focuses it', () => {
    h.button('New chat').click();
    h.button('Add a message').click();
    h.button('Add a message').click();
    expect(h.app.state.m.map((m) => m.kind)).toEqual(['me', 'them']);
    expect(document.activeElement).toBe(h.boxes()[1]);
  });

  it('changing who says it redraws and keeps the focus on the choice', () => {
    const sel = h.root.querySelector<HTMLSelectElement>('select[aria-label="Kind of message 1"]')!;
    type(sel, 'step');
    expect(h.app.state.m[0].kind).toBe('step');
    expect(document.activeElement).toBe(h.root.querySelector('select[aria-label="Kind of message 1"]'));
  });

  it('Enter adds a message after this one; Shift+Enter does not', () => {
    const n = h.app.state.m.length;
    const e = key(h.boxes()[1], 'Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(h.app.state.m.length).toBe(n + 1);
    expect(h.app.state.m[2]).toMatchObject({ kind: 'me', text: '' });
    expect(document.activeElement).toBe(h.boxes()[2]);
    const s = key(h.boxes()[0], 'Enter', true);
    expect(s.defaultPrevented).toBe(false);
    expect(h.app.state.m.length).toBe(n + 1);
    key(h.boxes()[0], 'a');
    expect(h.app.state.m.length).toBe(n + 1);
  });

  it('R1.1-5: the Enter that ends an input method\'s composition adds nothing (isComposing, or Safari\'s keyCode 229)', () => {
    const n = h.app.state.m.length;
    const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
    h.boxes()[0].dispatchEvent(composing);
    const safari = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true });
    h.boxes()[0].dispatchEvent(safari);
    expect(h.app.state.m.length).toBe(n);
    expect(composing.defaultPrevented || safari.defaultPrevented).toBe(false);
  });

  it('S2-5: on a touch-first device Enter makes a new line, and "Add a message" adds a message', async () => {
    h = setup({ device: { touchFirst: true, canShareFiles: true } });
    await h.app.fontsReady;
    const n = h.app.state.m.length;
    expect(key(h.boxes()[0], 'Enter').defaultPrevented).toBe(false);
    expect(h.app.state.m.length).toBe(n);
    h.button('Add a message').click();
    expect(h.app.state.m.length).toBe(n + 1);
  });

  it('AC-18: "Move up" moves the message and keeps the focus on it', () => {
    h.button('Move message 3 up').click();
    expect(h.app.state.m.slice(0, 3).map((m) => m.text)).toEqual(['Make my laptop more secure.', 'What are the new passwords?', 'Done. I changed **all your passwords**.']);
    expect(document.activeElement).toBe(h.button('Move message 2 up'));
    h.button('Move message 2 up').click();
    expect(h.app.state.m[0].text).toBe('What are the new passwords?');
    expect(document.activeElement).toBe(h.boxes()[0]);
    expect(h.button('Move message 1 up').disabled).toBe(true);
  });

  it('AC-18: "Delete" removes the message and focuses the next box, or "Add a message" after the last', () => {
    h.button('Delete message 2').click();
    expect(h.app.state.m).toHaveLength(5);
    expect(document.activeElement).toBe(h.boxes()[1]);
    h.button('Delete message 5').click();
    expect(document.activeElement).toBe(h.button('Add a message'));
  });
});

describe('AC-6 and AC-7: kinds and the WhatsApp fields', () => {
  it('keeps a message the look does not draw, marked, and draws it again in a look that has it', () => {
    h.button('Bug').click();
    h.button('WhatsApp').click();
    const row = h.boxes()[1].closest('li')!;
    expect(row.textContent).toContain(TEXT.notShown);
    expect(row.querySelector('select')!.value).toBe('step');
    expect(h.boxes()[1].getAttribute('aria-describedby')).toBe(row.querySelector('.off-note')!.id);
    expect(h.texts()).not.toContain('Ran 1 command, deleted a file');
    h.button('Claude app, Code tab').click();
    expect(h.boxes()[1].closest('li')!.textContent).not.toContain(TEXT.notShown);
    expect(h.texts()).toContain('Ran 1 command, deleted a file');
  });

  it('in WhatsApp each message has a time and a reaction, both drawn; a date line has neither', () => {
    h.button('Mum').click();
    expect(h.root.querySelector('[aria-label="Time of message 1"]')).toBeNull();
    const time = h.root.querySelector<HTMLInputElement>('[aria-label="Time of message 2"]')!;
    const react = h.root.querySelector<HTMLInputElement>('[aria-label="Emoji reaction to message 2"]')!;
    expect(time.value).toBe('6:02 PM');
    type(time, '7:15 AM');
    type(react, ' 🎉 ');
    expect(h.app.state.m[1]).toMatchObject({ time: '7:15 AM', reaction: '🎉' });
    expect(h.texts()).toEqual(expect.arrayContaining(['7:15\u2009AM', '🎉']));
    h.button('Claude in a browser').click();
    expect(h.root.querySelector('[aria-label="Time of message 2"]')).toBeNull();
  });
});

describe('AC-8: the settings', () => {
  it('each field changes the state the picture is drawn from', () => {
    type(h.field('Title'), 'Other title');
    type(h.field('Model name'), 'Model X');
    type(h.field('Beside each question'), '1 min ago');
    type(h.field('Open tabs'), '150');
    type(h.field('Phone clock'), '10:10');
    type(h.field('Beside the clock'), 'location');
    type(h.field('Signal bars'), '2');
    type(h.field('Battery %'), '');
    expect(h.app.state).toMatchObject({ title: 'Other title', model: 'Model X', ago: '1 min ago', tabs: 150, clock: '10:10', icon: 'location', sig: 2, bat: 0 });
    expect(h.texts()).toEqual(expect.arrayContaining(['Other title', 'Model X', '1 min ago', '100', '10:10']));
    const dark = h.field('Dark picture') as HTMLInputElement;
    dark.checked = false;
    dark.dispatchEvent(new Event('change'));
    expect(h.app.state.dark).toBe(false);
    h.button('Claude app, Code tab').click();
    type(h.field('Number in the ring'), '64');
    expect(h.texts()).toContain('64');
    h.button('WhatsApp').click();
    type(h.field('Name'), 'Jo');
    type(h.field('Line under the name'), 'typing…');
    expect(h.texts()).toEqual(expect.arrayContaining(['Jo', 'typing…']));
  });
});

describe('AC-9: the photo', () => {
  const choose = async (file: File) => {
    const input = h.root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await Promise.resolve();
    await Promise.resolve();
  };

  it('draws a chosen photo; "Remove photo" brings back the silhouette', async () => {
    h.button('Mum').click();
    await choose(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(h.app.state.photo).not.toBeNull();
    expect(contexts.get(h.app.canvas)!.calls.some((c) => c.op == 'drawImage')).toBe(true);
    const remove = h.button('Remove photo');
    expect(remove.disabled).toBe(false);
    remove.click();
    expect(h.app.state.photo).toBeNull();
    expect(contexts.get(h.app.canvas)!.calls.some((c) => c.op == 'drawImage')).toBe(false);
  });

  it('a file that is not a readable picture shows the sentence and leaves the picture as it was', async () => {
    h = setup({ decodePhoto: vi.fn(() => Promise.reject(new Error('bad'))) });
    await h.app.fontsReady;
    h.button('Mum').click();
    const before = h.texts();
    await choose(new File(['not a picture'], 'a.txt', { type: 'text/plain' }));
    expect(h.root.querySelector('.error')!.textContent).toBe(TEXT.badPhoto);
    expect(h.app.state.photo).toBeNull();
    expect(h.texts()).toEqual(before);
  });

  it('R1.2-3: a decode that ends after "Remove photo" is dropped', async () => {
    let done: (p: Photo) => void = () => {};
    const small = { width: 5, height: 5 } as unknown as Photo;
    const decode = vi.fn().mockResolvedValueOnce(small).mockImplementationOnce(() => new Promise<Photo>((r) => (done = r)));
    h = setup({ decodePhoto: decode });
    await h.app.fontsReady;
    h.button('Mum').click();
    await choose(new File(['s'], 'small.jpg', { type: 'image/jpeg' }));
    expect(h.app.state.photo).toBe(small);
    await choose(new File(['x'], 'big.jpg', { type: 'image/jpeg' }));
    h.button('Remove photo').click();
    done({ width: 10, height: 10 } as unknown as Photo);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.app.state.photo).toBeNull();
    expect(h.button('Remove photo').disabled).toBe(true);
  });

  it('R1.2-3: of two choices, the later one stays, whichever decode ends first; a late failure says nothing', async () => {
    const pending: ((p: Photo | null) => void)[] = [];
    h = setup({ decodePhoto: () => new Promise<Photo>((res, rej) => pending.push((p) => (p ? res(p) : rej(new Error('bad'))))) });
    await h.app.fontsReady;
    h.button('Mum').click();
    const first = { width: 11, height: 11 } as unknown as Photo;
    const second = { width: 22, height: 22 } as unknown as Photo;
    await choose(new File(['1'], 'slow.jpg', { type: 'image/jpeg' }));
    await choose(new File(['2'], 'fast.jpg', { type: 'image/jpeg' }));
    pending[1](second);
    await Promise.resolve();
    await Promise.resolve();
    pending[0](first);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.app.state.photo).toBe(second);
    await choose(new File(['3'], 'broken.jpg', { type: 'image/jpeg' }));
    await choose(new File(['4'], 'good.jpg', { type: 'image/jpeg' }));
    pending[3](first);
    await Promise.resolve();
    pending[2](null);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.app.state.photo).toBe(first);
    expect(h.root.querySelector('.error')!.textContent).toBe('');
  });

  it('ignores a change with no file', async () => {
    h.button('Mum').click();
    const input = h.root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(h.deps.decodePhoto).not.toHaveBeenCalled();
  });
});

describe('AC-10: replacing a typed chat', () => {
  it('asks before "New chat" or an example once a message, the title or the name changed; Cancel changes nothing', () => {
    h.button('New chat').click();
    expect(h.deps.confirm).not.toHaveBeenCalled();
    expect(h.app.state.m).toHaveLength(0);
    h.button('Laptop').click();
    type(h.field('Title'), 'Mine');
    (h.deps.confirm as ReturnType<typeof vi.fn>).mockReturnValueOnce(false);
    h.button('Bug').click();
    expect(h.deps.confirm).toHaveBeenCalledWith('Replace the chat you have typed?');
    expect(h.app.state.title).toBe('Mine');
    expect(h.app.state.skin).toBe('web');
    h.button('Bug').click();
    expect(h.app.state.skin).toBe('code');
  });

  it('asks after a message was typed, added or deleted, but not after a setting changed', () => {
    type(h.field('Phone clock'), '8:00');
    h.button('Bug').click();
    expect(h.deps.confirm).not.toHaveBeenCalled();
    for (const act of [() => type(h.boxes()[0], 'x'), () => h.button('Add a message').click(), () => h.button('Delete message 1').click()]) {
      act();
      h.button('Laptop').click();
      expect(h.deps.confirm).toHaveBeenCalledTimes(1);
      (h.deps.confirm as ReturnType<typeof vi.fn>).mockClear();
      h.button('Bug').click();
    }
  });
});

describe('AC-11 and AC-12: the picture\'s size and the limits', () => {
  it('the line is on by default and can be switched off', () => {
    expect(h.app.plan).toMatchObject({ H: 852, M: 26, scale: 3 });
    const mark = h.field('“Made-up chat” under the picture') as HTMLInputElement;
    expect(mark.checked).toBe(true);
    mark.checked = false;
    mark.dispatchEvent(new Event('change'));
    expect(h.app.plan?.M).toBe(0);
    expect(h.app.canvas.width).toBe(1179);
    expect(h.app.canvas.height).toBe(2556);
  });

  it('a message takes at most 2,000 characters; a chat at most 200 messages', () => {
    expect(h.boxes()[0].maxLength).toBe(2000);
    h.button('New chat').click();
    for (let i = 0; i < 205; i++) h.button('Add a message').click();
    expect(h.app.state.m).toHaveLength(200);
    expect(h.button('Add a message').disabled).toBe(true);
    expect(h.root.textContent).toContain(TEXT.full);
    key(h.boxes()[10], 'Enter');
    expect(h.app.state.m).toHaveLength(200);
  });

  it('a whole chat too long for one picture disables the main button and says so; the editor keeps working', () => {
    h.button('New chat').click();
    const full = h.field('Show the whole chat') as HTMLInputElement;
    full.checked = true;
    full.dispatchEvent(new Event('change'));
    for (let i = 0; i < 200; i++) h.button('Add a message').click();
    h.boxes().forEach((b) => type(b, 'word '.repeat(60)));
    expect(h.app.plan?.tooLong).toBe(true);
    expect(h.app.plan?.H).toBe(852);
    expect(h.main().disabled).toBe(true);
    expect(h.status()).toContain(TEXT.tooLong);
    h.button('Delete message 1').click();
    expect(h.app.state.m).toHaveLength(199);
    full.checked = false;
    full.dispatchEvent(new Event('change'));
    expect(h.main().disabled).toBe(false);
    expect(h.status()).not.toContain(TEXT.tooLong);
  });

  it('R4.2-1: with "Show the whole chat" on, a chat that fits one screen is drawn at one screen and is not marked', () => {
    const frame = h.app.canvas.parentElement!;
    h.button('New chat').click();
    h.button('Add a message').click();
    type(h.boxes()[0], 'Hi');
    const full = h.field('Show the whole chat') as HTMLInputElement;
    full.checked = true;
    full.dispatchEvent(new Event('change'));
    expect(h.app.plan?.H).toBe(852);
    expect(frame.classList.contains('whole')).toBe(false);
    // The nearest case the old code got right: once the chat grows past one screen, the frame is marked.
    for (let i = 0; i < 30; i++) h.button('Add a message').click();
    h.boxes().forEach((b) => type(b, 'One more line of the joke.'));
    expect(h.app.plan?.H).toBeGreaterThan(852);
    expect(h.app.plan?.tooLong).toBe(false);
    expect(frame.classList.contains('whole')).toBe(true);
  });

  it('R4.1-1: the frame is marked as the whole chat only while the whole chat is drawn, so a phone does not shrink it', () => {
    const frame = h.app.canvas.parentElement!;
    // The nearest case the old code got right: the screen-size picture is not marked, so it keeps the phone's cap.
    expect(frame.classList.contains('whole')).toBe(false);
    const full = h.field('Show the whole chat') as HTMLInputElement;
    full.checked = true;
    full.dispatchEvent(new Event('change'));
    // Laptop's whole chat is taller than one screen.
    expect(h.app.plan?.H).toBeGreaterThan(852);
    expect(frame.classList.contains('whole')).toBe(true);
    // Too long for one picture: the screen-size picture is drawn again, and is capped like it.
    for (let i = 0; i < 200; i++) h.button('Add a message').click();
    h.boxes().forEach((b) => type(b, 'word '.repeat(60)));
    expect(h.app.plan?.tooLong).toBe(true);
    expect(frame.classList.contains('whole')).toBe(false);
    full.checked = false;
    full.dispatchEvent(new Event('change'));
    expect(frame.classList.contains('whole')).toBe(false);
  });
});

describe('AC-13 and AC-14: saving and sharing', () => {
  it('AC-13: off a touch-first device the main button downloads made-up-chat.png, without text chunks', async () => {
    expect(h.main().textContent).toBe('Save picture');
    h.main().click();
    expect(h.deps.download).toHaveBeenCalledWith('blob:picture', 'made-up-chat.png');
    const blob = (h.deps.createUrl as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    const bytes = await bytesOf(blob);
    expect(pngChunks(bytes).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(h.deps.track).toHaveBeenCalledWith('picture', { look: 'web', way: 'download' });
    h.main().click();
    expect(h.deps.revokeUrl).toHaveBeenCalledWith('blob:picture');
  });

  it('AC-14: on a touch-first device that shares files, one press calls share once, synchronously, with one PNG file', async () => {
    const calls: { files: File[] }[] = [];
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: (d) => (calls.push(d), Promise.resolve()) });
    await h.app.fontsReady;
    expect(h.main().textContent).toBe('Share picture');
    type(h.boxes()[0], 'Edited right before the press');
    h.main().click();
    expect(calls).toHaveLength(1);
    expect(Object.keys(calls[0])).toEqual(['files']);
    expect(calls[0].files).toHaveLength(1);
    expect(calls[0].files[0]).toMatchObject({ name: 'made-up-chat.png', type: 'image/png' });
    await Promise.resolve();
    expect(h.deps.track).toHaveBeenCalledWith('picture', { look: 'web', way: 'share' });
  });

  it('AC-14: cancelling the share sheet shows nothing; another failure shows the picture to hold', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => Promise.reject(abort) });
    await h.app.fontsReady;
    h.main().click();
    await new Promise((r) => setTimeout(r, 0));
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(true);
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => Promise.reject(new Error('NotAllowedError')) });
    await h.app.fontsReady;
    h.main().click();
    await new Promise((r) => setTimeout(r, 0));
    const hold = h.root.querySelector('.hold') as HTMLElement;
    expect(hold.hidden).toBe(false);
    expect(hold.textContent).toContain(TEXT.hold);
    expect(hold.querySelector('img')!.getAttribute('src')).toBe('blob:picture');
    expect(hold.querySelector('a')!.getAttribute('download')).toBe('made-up-chat.png');
    expect(document.activeElement).toBe(hold.querySelector('a'));
    // The next edit hides the picture, which no longer matches.
    type(h.boxes()[0], 'changed');
    expect(hold.hidden).toBe(true);
  });

  it('R1.1-3: a second press while the share sheet is still open does nothing; once it closes, a press shares again', async () => {
    let finish: () => void = () => {};
    const share = vi.fn(() => new Promise<void>((r) => (finish = r)));
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share });
    await h.app.fontsReady;
    h.main().click();
    h.main().click();
    expect(share).toHaveBeenCalledTimes(1);
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(true);
    finish();
    await new Promise((r) => setTimeout(r, 0));
    h.main().click();
    expect(share).toHaveBeenCalledTimes(2);
  });

  it('R1.1-3: an InvalidStateError from share (another share open) shows no fallback', async () => {
    const busy = Object.assign(new Error('busy'), { name: 'InvalidStateError' });
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => Promise.reject(busy) });
    await h.app.fontsReady;
    h.main().click();
    await new Promise((r) => setTimeout(r, 0));
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(true);
    expect(h.deps.track).not.toHaveBeenCalled();
  });

  it('R1.2-4: a share that never settles: a press within the grace does nothing, a later press offers the picture to hold', async () => {
    const share = vi.fn(() => new Promise<void>(() => {}));
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share });
    await h.app.fontsReady;
    const hold = h.root.querySelector('.hold') as HTMLElement;
    h.main().click();
    clock += SHARE_GRACE_MS - 1;
    h.main().click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(hold.hidden).toBe(true);
    clock += 2;
    h.main().click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(hold.hidden).toBe(false);
    expect(h.deps.track).toHaveBeenCalledWith('picture', { look: 'web', way: 'hold' });
  });

  it('R1.2-4: an InvalidStateError is quiet within the grace, and offers the picture to hold after it', async () => {
    const busy = Object.assign(new Error('busy'), { name: 'InvalidStateError' });
    let reject: (e: Error) => void = () => {};
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => new Promise<void>((_, r) => (reject = r)) });
    await h.app.fontsReady;
    h.main().click();
    clock += SHARE_GRACE_MS + 1;
    reject(busy);
    await new Promise((r) => setTimeout(r, 0));
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(false);
  });

  it('AC-14: a share that throws at once also shows the picture to hold', async () => {
    h = setup({
      device: { touchFirst: true, canShareFiles: true },
      share: () => {
        throw new TypeError('no');
      },
    });
    await h.app.fontsReady;
    h.main().click();
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(false);
  });

  it('S2-6: a touch-first device that cannot share files shows the picture to hold with the download link', async () => {
    h = setup({ device: { touchFirst: true, canShareFiles: false } });
    await h.app.fontsReady;
    expect(h.main().textContent).toBe('Save picture');
    h.main().click();
    expect(h.deps.share).not.toHaveBeenCalled();
    expect(h.deps.download).not.toHaveBeenCalled();
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(false);
    expect(h.deps.track).toHaveBeenCalledWith('picture', { look: 'web', way: 'hold' });
  });

  it('AC-15: when the PNG cannot be made, it says so, and a later success clears it', () => {
    dataUrl = () => 'data:,';
    h.main().click();
    expect(h.status()).toBe(TEXT.pngFailed);
    expect(h.deps.download).not.toHaveBeenCalled();
    dataUrl = () => dataUrlOf(pngBytes());
    h.main().click();
    expect(h.status()).toBe('');
    expect(h.deps.download).toHaveBeenCalledTimes(1);
  });
});

describe('the picture, large', () => {
  // jsdom has the dialog element without its methods: these do what the browser's do, as far as the page sees.
  const proto = HTMLDialogElement.prototype;
  const own = { showModal: proto.showModal, close: proto.close };
  beforeAll(() => {
    proto.showModal = function (this: HTMLDialogElement) {
      this.open = true;
      this.querySelector('button')?.focus();
    };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterAll(() => void Object.assign(proto, own));
  // A test may leave it open.
  afterEach(() => document.documentElement.classList.remove('still'));

  const NAME = 'See the picture large';
  const dialog = () => h.root.querySelector('dialog')!;
  /** Its "Close"; the replies have a button of that name too. */
  const shut = () => dialog().querySelector('button')!;
  const picture = () => dialog().querySelector('img')!;
  const locked = () => document.documentElement.classList.contains('still');
  const phone = { touchFirst: true, canShareFiles: true };

  it('a press on the picture, or its button by keyboard, opens the PNG that would be saved, named by the chat\'s text', async () => {
    const made: Blob[] = [];
    h = setup({ createUrl: vi.fn((b: Blob) => (made.push(b), `blob:picture-${made.length}`)) });
    await h.app.fontsReady;
    expect(dialog().open).toBe(false);
    for (const press of [() => h.app.canvas.click(), () => h.button(NAME).click()]) {
      press();
      expect(dialog().open).toBe(true);
      expect(dialog().getAttribute('aria-label')).toBe('The picture, large');
      expect(picture().getAttribute('src')).toBe(`blob:picture-${made.length}`);
      expect(picture().alt).toBe(h.app.canvas.getAttribute('aria-label'));
      expect([picture().getAttribute('width'), picture().getAttribute('height')]).toEqual([String(h.app.canvas.width), String(h.app.canvas.height)]);
      expect(pngChunks(await bytesOf(made.at(-1)!)).map((c) => c.type)).not.toContain('tEXt');
      dialog().close();
    }
    expect(made).toHaveLength(2);
    expect(h.deps.track).not.toHaveBeenCalled();
  });

  it('"Close" and a press outside the picture close it; a press on the picture does not; the focus comes back and the file is let go', () => {
    const outside = [() => dialog().click(), () => shut().click(), () => shut().parentElement!.click()];
    for (const close of outside) {
      h.app.canvas.click();
      expect(document.activeElement).toBe(shut());
      expect(locked()).toBe(true);
      picture().click();
      expect(dialog().open).toBe(true);
      close();
      expect(dialog().open).toBe(false);
      expect(locked()).toBe(false);
      expect(document.activeElement).toBe(h.button(NAME));
      expect(h.deps.revokeUrl).toHaveBeenLastCalledWith('blob:picture');
      expect(picture().hasAttribute('src')).toBe(false);
    }
  });

  it('shows the latest words, and a picture that changes while it is open (a photo decoded late)', async () => {
    let done: (p: Photo) => void = () => {};
    let n = 0;
    h = setup({ decodePhoto: () => new Promise<Photo>((r) => (done = r)), createUrl: vi.fn(() => `blob:picture-${++n}`) });
    await h.app.fontsReady;
    h.button('WhatsApp').click();
    const file = h.field('Photo') as HTMLInputElement;
    Object.defineProperty(file, 'files', { configurable: true, value: [new File(['x'], 'p.png')] });
    file.dispatchEvent(new Event('change'));
    type(h.boxes()[0], 'The very latest words');
    h.app.canvas.click();
    expect(picture().alt).toContain('The very latest words');
    expect(picture().getAttribute('src')).toBe('blob:picture-1');
    done({ width: 10, height: 10 } as unknown as Photo);
    await Promise.resolve();
    await Promise.resolve();
    expect(picture().getAttribute('src')).toBe('blob:picture-2');
    expect(h.deps.revokeUrl).toHaveBeenCalledWith('blob:picture-1');
  });

  it('opens only what can be saved: not while the fonts load, nor when the PNG cannot be made, which it says', async () => {
    let loaded: (ok: boolean) => void = () => {};
    h = setup({ loadFonts: () => new Promise((r) => (loaded = r)) });
    expect(h.button(NAME).disabled).toBe(true);
    h.app.canvas.click();
    expect(dialog().open).toBe(false);
    loaded(true);
    await h.app.fontsReady;
    dataUrl = () => 'data:,';
    h.app.canvas.click();
    expect(dialog().open).toBe(false);
    expect(locked()).toBe(false);
    expect(h.status()).toBe(TEXT.pngFailed);
    dataUrl = () => dataUrlOf(pngBytes([]));
    h.app.canvas.click();
    expect(dialog().open).toBe(true);
    expect(h.status()).toBe('');
  });

  it('a chat too long for one picture has no large view, and the hint is not shown', () => {
    const hint = () => [...h.root.querySelectorAll('p')].find((p) => p.textContent == 'Press the picture to see it large.')!;
    expect(hint().hidden).toBe(false);
    h.app.state.m = Array.from({ length: 80 }, () => ({ ...h.app.state.m[0], text: 'A long line about the weather. '.repeat(20) }));
    (h.field('Show the whole chat') as HTMLInputElement).click();
    expect(h.app.plan!.tooLong).toBe(true);
    expect(h.button(NAME).disabled).toBe(true);
    expect(hint().hidden).toBe(true);
    (h.field('Show the whole chat') as HTMLInputElement).click();
    expect(h.button(NAME).disabled).toBe(false);
    expect(hint().hidden).toBe(false);
  });

  it('leaves the picture to press and hold as it was, with its file', async () => {
    let n = 0;
    h = setup({ device: { touchFirst: true, canShareFiles: false }, createUrl: vi.fn(() => `blob:picture-${++n}`) });
    await h.app.fontsReady;
    h.main().click();
    const hold = h.root.querySelector('.hold') as HTMLElement;
    const src = hold.querySelector('img')!.getAttribute('src');
    h.app.canvas.click();
    shut().click();
    expect(hold.hidden).toBe(false);
    expect(hold.querySelector('img')!.getAttribute('src')).toBe(src);
    expect(hold.querySelector('a')!.getAttribute('href')).toBe(src);
    expect(h.deps.revokeUrl).not.toHaveBeenCalledWith(src);
  });

  it('looking at it large between two presses changes neither: the second press of a share that hangs, nor a late failure', async () => {
    let reject: (e: Error) => void = () => {};
    const share = vi.fn(() => new Promise<void>((_, r) => (reject = r)));
    h = setup({ device: phone, share });
    await h.app.fontsReady;
    const hold = () => h.root.querySelector('.hold') as HTMLElement;
    h.main().click();
    h.app.canvas.click();
    shut().click();
    clock += SHARE_GRACE_MS;
    h.main().click();
    expect(share).toHaveBeenCalledTimes(1);
    expect(hold().hidden).toBe(false);

    h = setup({ device: phone, share });
    await h.app.fontsReady;
    h.main().click();
    h.app.canvas.click();
    shut().click();
    reject(new Error('NotAllowedError'));
    await new Promise((r) => setTimeout(r, 0));
    expect(hold().hidden).toBe(false);
  });
});

describe('AC-15: honest states', () => {
  it('says "Loading fonts…" with the main button disabled until the fonts load', async () => {
    let done: (ok: boolean) => void = () => {};
    h = setup({ loadFonts: () => new Promise<boolean>((r) => (done = r)) });
    expect(h.status()).toBe(TEXT.loading);
    expect(h.main().disabled).toBe(true);
    done(true);
    await h.app.fontsReady;
    expect(h.status()).toBe('');
    expect(h.main().disabled).toBe(false);
  });

  it('when a font fails, says so with "Try again", and saving stays possible', async () => {
    const load = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(true);
    h = setup({ loadFonts: load });
    await h.app.fontsReady;
    expect(h.status()).toBe(`${TEXT.fontsFailed} ${TEXT.tryAgain}`);
    expect(h.main().disabled).toBe(false);
    h.button('Try again').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(h.status()).toContain(TEXT.fontsFailed);
    h.button('Try again').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(load).toHaveBeenCalledTimes(3);
    expect(h.status()).toBe('');
  });

  it('an empty chat says "Add a message to start."', () => {
    const empty = h.root.querySelector('.empty') as HTMLElement;
    expect(empty.hidden).toBe(true);
    h.button('New chat').click();
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toBe(TEXT.empty);
    expect(h.app.canvas.getAttribute('aria-label')).toBe('Preview: an empty chat');
  });
});

describe('AC-16: nothing is kept', () => {
  it('stores nothing typed or chosen in the browser, and says so', () => {
    type(h.boxes()[0], 'MARKER-typed');
    type(h.field('Title'), 'MARKER-title');
    h.main().click();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe('');
    expect(h.root.textContent).toContain(TEXT.privacy);
    // AC-25 replaced AC-16's sentence once replies can be asked for.
    expect(TEXT.privacy).toBe('What you type stays on your device unless you ask for AI replies. The photo you choose never leaves it. Visits are counted without cookies.');
  });
});

describe('AC-18: names and focus', () => {
  it('every control has an accessible name', () => {
    h.button('WhatsApp').click();
    for (const c of h.root.querySelectorAll('button, input, select, textarea, a')) {
      const name = c.getAttribute('aria-label') || c.closest('label')?.textContent?.trim() || c.textContent?.trim();
      expect(name, c.outerHTML).toBeTruthy();
    }
  });

  it('the canvas is an image named by the chat\'s text', () => {
    expect(h.app.canvas.getAttribute('role')).toBe('img');
    expect(h.app.canvas.getAttribute('aria-label')).toContain('You: Make my laptop more secure. Claude: Done.');
  });
});

describe('AC-19: the page theme does not change the picture', () => {
  it('draws with "Dark picture" only', () => {
    document.documentElement.dataset.theme = 'light';
    document.dispatchEvent(new CustomEvent('hw-themechange', { detail: { theme: 'light' } }));
    type(h.boxes()[0], 'redraw');
    const fills = contexts.get(h.app.canvas)!.calls.filter((c) => c.op == 'fillRect').map((c) => c.fill);
    expect(fills[0]).toBe('#191919');
    expect(h.app.state.dark).toBe(true);
  });
});

describe('R1.3-2: a share that rejects late', () => {
  it('after a later press offered the picture to hold, and an edit, a late failure leaves the newer picture alone', async () => {
    let reject: (e: Error) => void = () => {};
    const share = vi.fn(() => new Promise<void>((_, r) => (reject = r)));
    let n = 0;
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share, createUrl: vi.fn(() => `blob:picture-${++n}`) });
    await h.app.fontsReady;
    const hold = h.root.querySelector('.hold') as HTMLElement;
    h.main().click();
    clock += SHARE_GRACE_MS + 1;
    type(h.boxes()[0], 'Edited after the first press');
    h.main().click();
    expect(hold.hidden).toBe(false);
    const newer = hold.querySelector('img')!.getAttribute('src');
    expect(newer).toBe('blob:picture-1');
    reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(hold.hidden).toBe(false);
    expect(hold.querySelector('img')!.getAttribute('src')).toBe(newer);
    expect(h.deps.revokeUrl).not.toHaveBeenCalledWith(newer);
    expect(h.deps.track).toHaveBeenCalledTimes(1);
  });

  it('an edit after the press, with no second press: the old picture is not shown; the next press makes the current one', async () => {
    let reject: (e: Error) => void = () => {};
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => new Promise<void>((_, r) => (reject = r)) });
    await h.app.fontsReady;
    const hold = h.root.querySelector('.hold') as HTMLElement;
    h.main().click();
    type(h.boxes()[0], 'Edited while the sheet was open');
    reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(hold.hidden).toBe(true);
    expect(h.deps.track).not.toHaveBeenCalled();
  });

  it('the nearest case the old code got right: a failure with no redraw in between still shows the picture to hold', async () => {
    let reject: (e: Error) => void = () => {};
    h = setup({ device: { touchFirst: true, canShareFiles: true }, share: () => new Promise<void>((_, r) => (reject = r)) });
    await h.app.fontsReady;
    h.main().click();
    clock += SHARE_GRACE_MS + 1;
    reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    await new Promise((r) => setTimeout(r, 0));
    expect((h.root.querySelector('.hold') as HTMLElement).hidden).toBe(false);
  });
});

describe('R1.3-3: a photo decoded after a change of look', () => {
  const choose = async (file: File) => {
    const input = h.root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  };

  it('enables the "Remove photo" button shown now, which then removes the photo', async () => {
    let done: (p: Photo) => void = () => {};
    h = setup({ decodePhoto: vi.fn(() => new Promise<Photo>((r) => (done = r))) });
    await h.app.fontsReady;
    h.button('Mum').click();
    await choose(new File(['x'], 'big.png', { type: 'image/png' }));
    h.button('Claude in a browser').click();
    h.button('WhatsApp').click();
    expect(h.button('Remove photo').disabled).toBe(true);
    done({ width: 10, height: 10 } as unknown as Photo);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.app.state.photo).not.toBeNull();
    expect(h.button('Remove photo').disabled).toBe(false);
    h.button('Remove photo').click();
    expect(h.app.state.photo).toBeNull();
  });

  it('another form of the same case: the decode lands while another look is shown; returning shows the button enabled', async () => {
    let done: (p: Photo) => void = () => {};
    h = setup({ decodePhoto: vi.fn(() => new Promise<Photo>((r) => (done = r))) });
    await h.app.fontsReady;
    h.button('Mum').click();
    await choose(new File(['x'], 'big.png', { type: 'image/png' }));
    h.button('Claude in a browser').click();
    done({ width: 10, height: 10 } as unknown as Photo);
    await Promise.resolve();
    await Promise.resolve();
    h.button('WhatsApp').click();
    expect(h.button('Remove photo').disabled).toBe(false);
  });
});

describe('AI replies (milestone 2)', () => {
  const KEY = 'sk-ant-test-not-a-real-key';
  const ai = () => h.root.querySelector('.ai') as HTMLElement;
  const aiStatus = () => ai().querySelector('.ai-status')!.textContent;
  const suggest = () => h.button(AI_TEXT.suggest);
  /** "Try again" is also the fonts' button: look inside the panel. */
  const again = () => [...ai().querySelectorAll('button')].find((b) => b.textContent == AI_TEXT.tryAgain)!;
  const keyField = () => h.field(AI_TEXT.keyLabel) as HTMLInputElement;
  const replyBoxes = () => [...ai().querySelectorAll<HTMLTextAreaElement>('.replies-list textarea')];
  const shown = (e: Element) => !e.closest('[hidden]');
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** The app with a stand-in for the request: each call waits until the test answers it. */
  function withAsk() {
    const calls: { key: string; input: ReplyInput; signal: AbortSignal; answer: (o: Outcome) => void }[] = [];
    const askReplies = vi.fn((key: string, input: ReplyInput, signal: AbortSignal) => new Promise<Outcome>((answer) => calls.push({ key, input, signal, answer })));
    let other: () => void = () => {};
    h = setup({ askReplies, onStorage: (l) => (other = l) });
    return { calls, askReplies, otherTab: () => other() };
  }
  /** The message boxes only (the replies are text boxes too). */
  const lastMessage = () => [...h.root.querySelectorAll<HTMLTextAreaElement>('.msgs textarea')].at(-1)!;
  const yourTurn = (text = 'Then change them back.') => {
    h.button('Add a message').click();
    type(lastMessage(), text);
  };

  beforeEach(() => localStorage.clear());

  it('AC-20: disabled with its sentence until your message is last; a blank message after it keeps it on', async () => {
    withAsk();
    await h.app.fontsReady;
    expect(suggest().disabled).toBe(true);
    expect(aiStatus()).toBe(AI_TEXT.writeFirst);
    yourTurn();
    expect(suggest().disabled).toBe(false);
    expect(aiStatus()).toBe('');
    key(h.boxes().at(-1)!, 'Enter');
    expect(h.boxes()).toHaveLength(8);
    expect(suggest().disabled).toBe(false);
    h.button('New chat').click();
    expect(suggest().disabled).toBe(true);
  });

  it('AC-20: the note takes up to 200 code points', () => {
    const note = h.field(AI_TEXT.note) as HTMLInputElement;
    type(note, '😂'.repeat(201));
    expect([...note.value]).toHaveLength(200);
    type(note, 'short');
    expect(note.value).toBe('short');
  });

  it('R4.1-2: the key field is a password field that takes at most KEY_MAX characters; a message box keeps its own cap', () => {
    withAsk();
    expect(keyField().type).toBe('password');
    expect(keyField().maxLength).toBe(KEY_MAX);
    // The nearest fields the old code already capped are unchanged by it.
    expect(h.boxes()[0].maxLength).toBe(2000);
  });

  it('AC-21: a press without a key asks for one and sends nothing; a typed key is kept by "Keep my key" until "Forget my key"', async () => {
    const { askReplies } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    suggest().click();
    expect(askReplies).not.toHaveBeenCalled();
    expect(aiStatus()).toBe(AI_TEXT.needKey);
    expect(document.activeElement).toBe(keyField());
    h.button(AI_TEXT.keepKey).click();
    expect(aiStatus()).toBe(AI_TEXT.needKey);
    type(keyField(), ` ${KEY} `);
    h.button(AI_TEXT.keepKey).click();
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
    expect(keyField().value).toBe('');
    expect(shown(keyField())).toBe(false);
    expect(ai().textContent).toContain(AI_TEXT.keyKept);
    // R2.3-2: the focus is on the kept line's sentence, not on "Forget my key".
    expect(document.activeElement?.textContent).toBe(AI_TEXT.keyKept);
    h.button(AI_TEXT.forget).click();
    expect(localStorage.getItem('hintwise.anthropicKey')).toBeNull();
    expect(shown(keyField())).toBe(true);
    expect(document.activeElement).toBe(keyField());
  });

  it('AC-21: a key typed and not kept is kept by the press itself', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    type(keyField(), KEY);
    suggest().click();
    expect(calls[0].key).toBe(KEY);
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
  });

  it('AC-21: a browser that will not keep the key says so and sends nothing', async () => {
    const refusing = { getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} } as unknown as Storage;
    const askReplies = vi.fn();
    h = setup({ storage: refusing, askReplies });
    await h.app.fontsReady;
    yourTurn();
    type(keyField(), KEY);
    suggest().click();
    expect(aiStatus()).toBe(AI_TEXT.notKept);
    expect(askReplies).not.toHaveBeenCalled();
  });

  it('AC-21: forgotten in another tab, the key is not used: the next press asks for a key; the other tab\'s change shows at once', async () => {
    const { askReplies, otherTab } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    otherTab();
    expect(shown(keyField())).toBe(false);
    yourTurn();
    localStorage.removeItem('hintwise.anthropicKey');
    // Before the other tab's event arrives, the press reads the storage and asks for a key.
    suggest().click();
    expect(askReplies).not.toHaveBeenCalled();
    expect(aiStatus()).toBe(AI_TEXT.needKey);
    expect(shown(keyField())).toBe(true);
  });

  it('AC-22 and AC-24: sends the chat as replyInput makes it; while waiting says so, with the button off and Cancel; Cancel is quiet', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    type(h.field(AI_TEXT.note) as HTMLInputElement, 'dry');
    yourTurn();
    const before = h.boxes().map((b) => b.value);
    suggest().click();
    expect(calls).toHaveLength(1);
    expect(calls[0].input).toEqual(replyInput(h.app.state, 'dry'));
    expect(aiStatus()).toBe(AI_TEXT.waiting);
    expect(suggest().disabled).toBe(true);
    const cancel = h.button(AI_TEXT.cancel);
    expect(cancel.hidden).toBe(false);
    suggest().click();
    expect(calls).toHaveLength(1);
    cancel.click();
    expect(calls[0].signal.aborted).toBe(true);
    expect(cancel.hidden).toBe(true);
    expect(aiStatus()).toBe('');
    expect(document.activeElement).toBe(suggest());
    // The cancelled request's late answer is dropped.
    calls[0].answer({ kind: 'replies', replies: ['late'] });
    await settle();
    expect(replyBoxes()).toHaveLength(0);
    expect(h.boxes().map((b) => b.value)).toEqual(before);
  });

  it('AC-24: each failure shows its own sentence, and the chat is unchanged; a cancel shows none', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    const before = h.boxes().map((b) => b.value);
    const sentences = new Set<string>();
    for (const why of ['key', 'limit', 'model', 'refused', 'connection', 'unreadable', 'declined', 'other'] as const) {
      suggest().click();
      calls.at(-1)!.answer({ kind: 'failed', why });
      await settle();
      expect(aiStatus()).toBe(WHY_TEXT[why]);
      sentences.add(aiStatus()!);
      expect(h.boxes().map((b) => b.value)).toEqual(before);
      expect(suggest().disabled).toBe(false);
    }
    expect(sentences.size).toBe(8);
    // CR-6: neither of the two new sentences promises a retry.
    expect(WHY_TEXT.model).toBe("This key cannot use the model Made-Up Chat asks for. The key's workspace may not allow it, or the model may have been retired.");
    expect(WHY_TEXT.refused).toBe('Anthropic refused this request. Try a shorter chat or note, or check your key.');
    for (const s of [WHY_TEXT.model, WHY_TEXT.refused]) expect(s).not.toMatch(/in a moment/);
    suggest().click();
    calls.at(-1)!.answer({ kind: 'failed', why: 'cancelled' });
    await settle();
    expect(aiStatus()).toBe('');
  });

  it('AC-23 and S2-2: up to three editable replies; "Use this one" puts the edited reply in the blank message\'s place and redraws', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    h.button('New chat').click();
    yourTurn('hi');
    key(h.boxes()[0], 'Enter');
    expect(h.app.state.m.map((m) => [m.kind, m.text])).toEqual([
      ['me', 'hi'],
      ['them', ''],
    ]);
    // A real click moves the focus to the button (jsdom's click() does not).
    suggest().focus();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['One', 'Two', 'Three'] });
    await settle();
    expect(replyBoxes().map((b) => b.value)).toEqual(['One', 'Two', 'Three']);
    expect(document.activeElement).toBe(replyBoxes()[0]);
    // Nothing is added without a press.
    expect(h.app.state.m).toHaveLength(2);
    replyBoxes()[1].value = 'Two, edited';
    h.button('Use this one (reply 2)').click();
    expect(h.app.state.m.map((m) => [m.kind, m.text])).toEqual([
      ['me', 'hi'],
      ['them', 'Two, edited'],
    ]);
    expect(h.texts()).toEqual(expect.arrayContaining(['Two, edited']));
    expect(replyBoxes()).toHaveLength(0);
    expect(document.activeElement).toBe(h.boxes()[1]);
    expect(suggest().disabled).toBe(true);
  });

  it('AC-23: with no blank message it is added at the end; "Try again" replaces the replies; "Close" changes nothing', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn('And?');
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A', 'B', 'C'] });
    await settle();
    again().click();
    expect(calls).toHaveLength(2);
    expect(replyBoxes().map((b) => b.value)).toEqual(['A', 'B', 'C']);
    calls[1].answer({ kind: 'replies', replies: ['D'] });
    await settle();
    expect(replyBoxes().map((b) => b.value)).toEqual(['D']);
    const before = h.app.state.m.map((m) => m.text);
    h.button(AI_TEXT.close).click();
    expect(replyBoxes()).toHaveLength(0);
    expect(h.app.state.m.map((m) => m.text)).toEqual(before);
    expect(document.activeElement).toBe(suggest());
    suggest().click();
    calls[2].answer({ kind: 'replies', replies: ['E'] });
    await settle();
    h.button('Use this one (reply 1)').click();
    expect(h.app.state.m.at(-1)).toMatchObject({ kind: 'them', text: 'E' });
    expect(h.app.state.m).toHaveLength(before.length + 1);
  });

  it('AC-23: using a reply while "Try again" is still running drops that request', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    again().click();
    h.button('Use this one (reply 1)').click();
    expect(calls[1].signal.aborted).toBe(true);
    calls[1].answer({ kind: 'replies', replies: ['late'] });
    await settle();
    expect(replyBoxes()).toHaveLength(0);
    expect(aiStatus()).toBe(AI_TEXT.writeFirst);
  });

  it('AC-23: a full chat with no blank message cannot take a reply, and says so', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    h.app.state.m = Array.from({ length: 200 }, (_, i) => ({ kind: i % 2 ? 'them' : 'me', text: `m${i}`, time: '', reaction: '' }) as const).map((m) => ({ ...m }));
    h.app.state.m[199].kind = 'me';
    type(h.field('Title'), 'redraw');
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    h.button('Use this one (reply 1)').click();
    expect(h.app.state.m).toHaveLength(200);
    expect(aiStatus()).toBe(AI_TEXT.full);
  });

  it('AC-25: says what is sent beside the button before any press, and the privacy sentence says when words leave', () => {
    expect(AI_TEXT.sends).toBe('Asking for replies sends the messages in this chat and your note to Anthropic. Your photo is never sent.');
    expect(ai().textContent).toContain(AI_TEXT.sends);
    expect(suggest().getAttribute('aria-describedby')).toBe('ai-sends');
    expect(document.getElementById('ai-sends')!.textContent).toBe(AI_TEXT.sends);
    expect(h.root.querySelector('.pv .note')!.textContent).toBe(
      'What you type stays on your device unless you ask for AI replies. The photo you choose never leaves it. Visits are counted without cookies.',
    );
  });

  it('R2.1-2: an answer that lands while the person types in the chat leaves the focus and the text where they are', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    const box = h.boxes()[2];
    box.focus();
    calls[0].answer({ kind: 'replies', replies: ['A', 'B'] });
    await settle();
    expect(replyBoxes().map((b) => b.value)).toEqual(['A', 'B']);
    expect(document.activeElement).toBe(box);
    expect(aiStatus()).toBe(AI_TEXT.ready);
  });

  it('R2.1-2: the nearest right case: the focus still on the press (or nowhere) moves to Reply 1', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().focus();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    expect(document.activeElement).toBe(replyBoxes()[0]);
    // "Try again" from a reply box: the old boxes go, so the focus moves to the new Reply 1.
    replyBoxes()[0].focus();
    again().click();
    calls[1].answer({ kind: 'replies', replies: ['B'] });
    await settle();
    expect(document.activeElement).toBe(replyBoxes()[0]);
    expect(replyBoxes()[0].value).toBe('B');
  });

  it('R2.1-2: "Close" after "Try again" drops the running request: its answer opens nothing', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    again().click();
    h.button(AI_TEXT.close).click();
    expect(calls[1].signal.aborted).toBe(true);
    const box = h.boxes()[1];
    box.focus();
    calls[1].answer({ kind: 'replies', replies: ['B'] });
    await settle();
    expect(replyBoxes()).toHaveLength(0);
    expect(document.activeElement).toBe(box);
    expect(suggest().disabled).toBe(false);
  });

  it('R2.1-3: a sentence about the key shows even while "Suggest replies" waits for your message', async () => {
    withAsk();
    await h.app.fontsReady;
    expect(aiStatus()).toBe(AI_TEXT.writeFirst);
    h.button(AI_TEXT.keepKey).click();
    // Both hold, so both show (R2.2-1): the key sentence and AC-20's.
    expect(aiStatus()).toBe(`${AI_TEXT.needKey} ${AI_TEXT.writeFirst}`);
    const refusing = { getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} } as unknown as Storage;
    h = setup({ storage: refusing });
    await h.app.fontsReady;
    type(keyField(), KEY);
    h.button(AI_TEXT.keepKey).click();
    expect(aiStatus()).toBe(`${AI_TEXT.notKept} ${AI_TEXT.writeFirst}`);
  });

  it('R2.1-4: a key with a character no key has is refused with its own sentence; quotes around a key are taken off', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    type(keyField(), 'sk-ant-\u200btest');
    suggest().click();
    expect(aiStatus()).toBe(AI_TEXT.badKey);
    expect(localStorage.getItem('hintwise.anthropicKey')).toBeNull();
    expect(calls).toHaveLength(0);
    type(keyField(), `“${KEY}”`);
    h.button(AI_TEXT.keepKey).click();
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
    // A bad key kept by an earlier version (another form): refused at the press, nothing sent.
    localStorage.setItem('hintwise.anthropicKey', `${KEY}…`);
    suggest().click();
    expect(aiStatus()).toBe(AI_TEXT.badKey);
    expect(calls).toHaveLength(0);
  });

  it('R2.1-6: "New chat" or an example drops the request and the replies of the chat it replaced', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    h.button('Mum').click();
    expect(calls[0].signal.aborted).toBe(true);
    calls[0].answer({ kind: 'replies', replies: ['old'] });
    await settle();
    expect(replyBoxes()).toHaveLength(0);
    h.button('Laptop').click();
    yourTurn();
    suggest().click();
    calls[1].answer({ kind: 'replies', replies: ['shown'] });
    await settle();
    expect(replyBoxes()).toHaveLength(1);
    h.button('New chat').click();
    expect(replyBoxes()).toHaveLength(0);
    expect(aiStatus()).toBe(AI_TEXT.writeFirst);
  });

  it('R2.1-7: a key read at the first press is not kept: forgotten in the other tab, the next press asks for a key', async () => {
    const { calls, otherTab } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    otherTab();
    yourTurn();
    suggest().click();
    expect(calls).toHaveLength(1);
    calls[0].answer({ kind: 'failed', why: 'other' });
    await settle();
    // The other tab forgets the key; its storage event has not arrived yet.
    localStorage.removeItem('hintwise.anthropicKey');
    suggest().click();
    expect(calls).toHaveLength(1);
    expect(aiStatus()).toBe(AI_TEXT.needKey);
  });

  it('Manager\'s observation 2: an emptied reply cannot be used', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    const use = h.button('Use this one (reply 1)');
    type(replyBoxes()[0], '   ');
    expect(use.disabled).toBe(true);
    type(replyBoxes()[0], 'B');
    expect(use.disabled).toBe(false);
  });

  it('Manager\'s observation 3: a key kept in memory says it is kept for this visit only', async () => {
    const win = Object.defineProperty({}, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } }) as { localStorage: Storage };
    h = setup({ storage: browserStorage(win) });
    await h.app.fontsReady;
    type(keyField(), KEY);
    h.button(AI_TEXT.keepKey).click();
    expect(ai().textContent).toContain(AI_TEXT.keyForVisit);
    expect(ai().textContent).not.toContain(AI_TEXT.keyKept);
  });

  it('R2.2-1: once the other side has the last word, AC-20\'s sentence shows with the button disabled, after replies, a failure or a key sentence', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    const otherSideTypes = () => {
      h.button('Add a message').click();
      type(lastMessage(), 'Fine, I will do it myself.');
    };
    // After a press without a key.
    yourTurn();
    suggest().click();
    expect(aiStatus()).toBe(AI_TEXT.needKey);
    otherSideTypes();
    expect(suggest().disabled).toBe(true);
    expect(aiStatus()).toBe(`${AI_TEXT.needKey} ${AI_TEXT.writeFirst}`);
    // After replies.
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    expect(aiStatus()).toBe(AI_TEXT.ready);
    otherSideTypes();
    expect(suggest().disabled).toBe(true);
    expect(aiStatus()).toBe(`${AI_TEXT.ready} ${AI_TEXT.writeFirst}`);
    // After a failure.
    yourTurn();
    suggest().click();
    calls[1].answer({ kind: 'failed', why: 'other' });
    await settle();
    expect(aiStatus()).toBe(WHY_TEXT.other);
    otherSideTypes();
    expect(suggest().disabled).toBe(true);
    expect(aiStatus()).toBe(`${WHY_TEXT.other} ${AI_TEXT.writeFirst}`);
    // The nearest right case: your message last again, and only the outcome sentence shows.
    yourTurn();
    expect(suggest().disabled).toBe(false);
    expect(aiStatus()).toBe(WHY_TEXT.other);
  });

  it('R2.2-2: a key typed and kept by "Suggest replies" leaves the focus on the press, and the replies take it', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    type(keyField(), KEY);
    suggest().focus();
    suggest().click();
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
    expect(document.activeElement).toBe(suggest());
    expect(document.activeElement).not.toBe(h.button(AI_TEXT.forget));
    // A second press while waiting does nothing, and the key stays.
    suggest().click();
    expect(calls).toHaveLength(1);
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    expect(document.activeElement).toBe(replyBoxes()[0]);
  });

  it('R2.3-2: "Keep my key" puts the focus on the kept sentence, which does nothing on Enter; "Forget my key" comes next and still forgets', async () => {
    withAsk();
    await h.app.fontsReady;
    type(keyField(), KEY);
    h.button(AI_TEXT.keepKey).click();
    const line = document.activeElement as HTMLElement;
    expect(line.tagName).toBe('P');
    expect(line.textContent).toBe(AI_TEXT.keyKept);
    expect(line.getAttribute('tabindex')).toBe('-1');
    // The next control in the kept row is "Forget my key".
    expect(line.nextElementSibling).toBe(h.button(AI_TEXT.forget));
    key(line, 'Enter');
    expect(localStorage.getItem('hintwise.anthropicKey')).toBe(KEY);
    h.button(AI_TEXT.forget).click();
    expect(localStorage.getItem('hintwise.anthropicKey')).toBeNull();
  });

  it('R2.2-3: the focus on "Cancel" or on "Try again" when the answer lands moves to Reply 1', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    h.button(AI_TEXT.cancel).focus();
    calls[0].answer({ kind: 'replies', replies: ['A'] });
    await settle();
    expect(document.activeElement).toBe(replyBoxes()[0]);
    again().focus();
    again().click();
    calls[1].answer({ kind: 'replies', replies: ['B'] });
    await settle();
    expect(document.activeElement).toBe(replyBoxes()[0]);
    expect(replyBoxes()[0].value).toBe('B');
  });

  it('R2.3-1: after a failure the focus goes back to the press, with or without a key kept first', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    // First use: the key typed, the press by keyboard; the disabled press gives the focus up (to body in a browser).
    type(keyField(), KEY);
    suggest().focus();
    suggest().click();
    (document.activeElement as HTMLElement).blur();
    calls[0].answer({ kind: 'failed', why: 'key' });
    await settle();
    expect(aiStatus()).toBe(WHY_TEXT.key);
    expect(document.activeElement).toBe(suggest());
    // With the key kept first, and another failure.
    suggest().click();
    (document.activeElement as HTMLElement).blur();
    calls[1].answer({ kind: 'failed', why: 'other' });
    await settle();
    expect(document.activeElement).toBe(suggest());
  });

  it('R2.3-1: the nearest right case: typing in a message while waiting, the failure leaves the focus and the words there', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    const box = h.boxes()[2];
    box.focus();
    calls[0].answer({ kind: 'failed', why: 'connection' });
    await settle();
    expect(document.activeElement).toBe(box);
    expect(aiStatus()).toBe(WHY_TEXT.connection);
  });

  it('R2.3-1: another form: when the chat no longer allows a press, the focus goes to the sentence', async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    localStorage.setItem('hintwise.anthropicKey', KEY);
    yourTurn();
    suggest().click();
    // The last message becomes the other side's while waiting (its kind is changed in the state, as the editor does).
    h.app.state.m.at(-1)!.kind = 'them';
    (document.activeElement as HTMLElement).blur();
    calls[0].answer({ kind: 'failed', why: 'other' });
    await settle();
    expect(suggest().disabled).toBe(true);
    expect(document.activeElement).toBe(ai().querySelector('.ai-status'));
    // A cancel is not a failure: the focus rule of "Cancel" stays (on the press).
  });

  it("Manager's observation 1: a key of quotes or spaces only asks for a key, not for a cleaner one", async () => {
    const { calls } = withAsk();
    await h.app.fontsReady;
    yourTurn();
    for (const typed of ["''", '“ ”', ' \u200b ']) {
      type(keyField(), typed);
      suggest().click();
      expect(aiStatus()).toBe(AI_TEXT.needKey);
    }
    // The nearest case the old code got right: a character no key has, with quotes around it, is still refused as such.
    type(keyField(), '"sk-ant-\u00e9"');
    suggest().click();
    expect(aiStatus()).toBe(AI_TEXT.badKey);
    expect(calls).toHaveLength(0);
  });

  describe('free replies (milestone 3)', () => {
    function withFree() {
      const calls: { input: ReplyInput; signal: AbortSignal; box: HTMLElement; answer: (o: Outcome) => void }[] = [];
      const askFree = vi.fn((input: ReplyInput, signal: AbortSignal, box: HTMLElement) => new Promise<Outcome>((answer) => calls.push({ input, signal, box, answer })));
      const own: { key: string; answer: (o: Outcome) => void }[] = [];
      const askReplies = vi.fn((key: string) => new Promise<Outcome>((answer) => own.push({ key, answer })));
      h = setup({ askFree, askReplies, now: undefined } as Partial<AppDeps>);
      return { calls, askFree, own, askReplies };
    }
    const radio = (label: string) => [...ai().querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((r) => r.parentElement?.textContent == label)!;

    it('AC-26: without the build switch, no free option, no check box and the AC-25 sentence alone', () => {
      expect(ai().querySelector('input[type="radio"]')).toBeNull();
      expect(ai().querySelector('.check')).toBeNull();
      expect(ai().textContent).not.toContain(AI_TEXT.free);
      expect(document.getElementById('ai-sends')!.textContent).toBe(AI_TEXT.sends);
    });

    it('AC-26: "Free replies" is offered and is the choice when no key is kept; a press asks for free replies with the chat as replyInput makes it', async () => {
      const { calls, askReplies } = withFree();
      await h.app.fontsReady;
      expect(radio(AI_TEXT.free).checked).toBe(true);
      expect(radio(AI_TEXT.ownKey).checked).toBe(false);
      expect(ai().querySelector('fieldset legend')!.textContent).toBe(AI_TEXT.choice);
      // The key's controls are not shown while free replies are chosen.
      expect(shown(keyField())).toBe(false);
      type(h.field(AI_TEXT.note) as HTMLInputElement, 'dry');
      yourTurn();
      suggest().focus();
      suggest().click();
      expect(calls).toHaveLength(1);
      expect(calls[0].input).toEqual(replyInput(h.app.state, 'dry'));
      expect(calls[0].box).toBe(ai().querySelector('.check'));
      expect(askReplies).not.toHaveBeenCalled();
      expect(aiStatus()).toBe(AI_TEXT.waiting);
      calls[0].answer({ kind: 'replies', replies: ['Free one', 'Free two'] });
      await settle();
      expect(replyBoxes().map((b) => b.value)).toEqual(['Free one', 'Free two']);
      expect(document.activeElement).toBe(replyBoxes()[0]);
      // "Try again" asks again (the bot check gives it a token of its own: test/free.test.ts).
      again().click();
      expect(calls).toHaveLength(2);
    });

    // Reviewer's test gap (review-m3-r1.md, Notes): the focus in the bot check's box, where Cloudflare may ask the person
    // to tick a box, counts as the press's own when the answer lands; a mutant without `checkBox.contains(a)` survived.
    it('m3 test gap: the focus inside the bot check\'s box when the replies land moves to Reply 1; a failure gives it to the press', async () => {
      const { calls } = withFree();
      await h.app.fontsReady;
      yourTurn();
      suggest().click();
      const inBox = document.createElement('button');
      calls[0].box.append(inBox);
      inBox.focus();
      expect(document.activeElement).toBe(inBox);
      calls[0].answer({ kind: 'replies', replies: ['After the check'] });
      await settle();
      expect(document.activeElement).toBe(replyBoxes()[0]);
      // A failure with the focus in the box: back to the press (R2.3-1's rule).
      again().click();
      const again2 = document.createElement('button');
      calls[1].box.append(again2);
      again2.focus();
      calls[1].answer({ kind: 'failed', why: 'check' });
      await settle();
      expect(document.activeElement).toBe(suggest());
    });

    it('m3 test gap: the nearest right case: the focus in a message box when the replies land stays there', async () => {
      const { calls } = withFree();
      await h.app.fontsReady;
      yourTurn();
      suggest().click();
      const box = h.boxes().at(-1)!;
      box.focus();
      calls[0].answer({ kind: 'replies', replies: ['Later'] });
      await settle();
      expect(replyBoxes().map((b) => b.value)).toEqual(['Later']);
      expect(document.activeElement).toBe(box);
    });

    it('AC-26: with a key kept, the own key is the choice; either can be chosen, and the own key path is as before', async () => {
      localStorage.setItem('hintwise.anthropicKey', KEY);
      const { calls, own } = withFree();
      await h.app.fontsReady;
      expect(radio(AI_TEXT.ownKey).checked).toBe(true);
      expect(ai().textContent).toContain(AI_TEXT.keyKept);
      yourTurn();
      suggest().click();
      expect(own.map((c) => c.key)).toEqual([KEY]);
      own[0].answer({ kind: 'failed', why: 'other' });
      await settle();
      radio(AI_TEXT.free).checked = true;
      radio(AI_TEXT.free).dispatchEvent(new Event('change'));
      expect(shown(h.button(AI_TEXT.forget))).toBe(false);
      expect(aiStatus()).toBe('');
      suggest().click();
      expect(calls).toHaveLength(1);
      expect(own).toHaveLength(1);
      // Back to the own key: its controls show again.
      radio(AI_TEXT.ownKey).checked = true;
      radio(AI_TEXT.ownKey).dispatchEvent(new Event('change'));
      expect(shown(h.button(AI_TEXT.forget))).toBe(true);
    });

    it('AC-26 to AC-29 and S2-3: each free failure has its sentence, never the own key\'s, and the chat is unchanged', async () => {
      const { calls } = withFree();
      await h.app.fontsReady;
      yourTurn();
      const before = h.boxes().map((b) => b.value);
      const cases: [Outcome & { kind: 'failed' }, string][] = [
        [{ kind: 'failed', why: 'check' }, 'The check did not go through. Try again.'],
        [{ kind: 'failed', why: 'off' }, 'Free replies are not switched on. You can use your own key.'],
        [{ kind: 'failed', why: 'other' }, 'Anthropic could not answer just now. Try again in a moment.'],
        [{ kind: 'failed', why: 'cap' }, 'The free replies are used up for now. You can use your own key.'],
        [{ kind: 'failed', why: 'cap', resetsAt: '2030-01-01T00:00:00Z' }, capText('2030-01-01T00:00:00Z', new Date())],
      ];
      for (const [out, sentence] of cases) {
        suggest().click();
        calls.at(-1)!.answer(out);
        await settle();
        expect(aiStatus()).toBe(sentence);
        expect(h.boxes().map((b) => b.value)).toEqual(before);
        expect(suggest().disabled).toBe(false);
      }
      expect(capText('2030-01-01T00:00:00Z', new Date())).toMatch(/^The free replies are used up for now\. They start again on \w+day, 1 January at .+\. You can use your own key\.$/);
    });

    it('AC-30: with free replies offered, the note beside the press says where a free reply goes, what runs first and what is kept', async () => {
      withFree();
      await h.app.fontsReady;
      const note = document.getElementById('ai-sends')!.textContent!;
      expect(note.startsWith(AI_TEXT.sends)).toBe(true);
      expect(note).toContain("through this app's server and the HintWise gateway to Anthropic");
      expect(note).toContain('a Cloudflare check runs first');
      expect(note).toContain('Neither this app nor the gateway stores the words');
      expect(note).toContain('the gateway keeps the number of calls and what they cost');
      expect(suggest().getAttribute('aria-describedby')).toBe('ai-sends');
    });
  });

  it('the default dependencies keep the key in localStorage, ask with the own key and listen for other tabs', () => {
    const deps = defaultDeps(window);
    expect(deps.storage).toBe(localStorage);
    const listen = vi.spyOn(window, 'addEventListener');
    const l = () => {};
    deps.onStorage(l);
    expect(listen).toHaveBeenCalledWith('storage', l);
    expect(typeof deps.askReplies).toBe('function');
  });
});
