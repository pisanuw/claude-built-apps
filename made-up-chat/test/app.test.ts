// @vitest-environment jsdom
// The page around the picture, under jsdom with a recording canvas: AC-3 to AC-19 as far as the DOM shows them.
// Pixels, real fonts, real files and the real share and download are checked in Playwright (e2e/).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Photo } from '../src/chat';
import { pngChunks } from '../src/export';
import { SHARE_GRACE_MS, TEXT, mount, type App, type AppDeps } from '../src/ui/app';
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
    expect(TEXT.privacy).toBe('What you type and the photo you choose stay on your device. Visits are counted without cookies.');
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
