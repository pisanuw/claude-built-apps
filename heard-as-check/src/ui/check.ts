/**
 * The upload screen and the Check screen (SPEC section 4; AC-13, AC-36): the
 * upload box appears only when the mount's health says the payload version
 * this page reads; otherwise "The checker is not available yet."; with that
 * version but `capture: false`, "The checker is not available." and a way to
 * ask again (D-75). A check
 * shows its stage words in the page's polite live region, a seconds counter
 * (not announced) and a cancel button, then hands the result's text on.
 */
import { NOT_AVAILABLE, DROP_HERE, STAGE_WORDS, UPLOAD_BYTES, MOUNT_WORDS } from '../core/text';
import { CheckError, matches, runCheck, type CheckApi } from '../lib/check';

export interface UploadDeps {
  api: CheckApi | null;
  /** The person's current access token, or null when the session has ended. */
  token: () => Promise<string | null>;
  /** The page's polite live region (AC-36). */
  announce: (words: string) => void;
  /** Called with the result's text and the file's name when a check is done. */
  onResult: (text: string, fileName: string) => void;
  /** The screen's life: aborted when the person changes or signs out. A running check then stops, and says and draws nothing (R3.1-4). */
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  every?: (fn: () => void, ms: number) => () => void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The signed-in upload screen. It asks the mount's health first (no token), then shows the box or the notice. */
export function uploadScreen(doc: Document, deps: UploadDeps): HTMLElement {
  const card = el(doc, 'section', { class: 'card', 'aria-labelledby': 'check-heading' });
  card.append(el(doc, 'h2', { id: 'check-heading' }, 'Check a tagged PDF'));
  const body = el(doc, 'div', { class: 'check-body' });
  card.append(body);
  // One status line that keeps its place: "Ask again" changes its words, so the change is read and focus stays (R3.2-2).
  const status = el(doc, 'p', { role: 'status' });
  const say = (words: string, notice: boolean) => {
    status.className = notice ? 'notice' : 'muted';
    status.textContent = words;
  };
  body.append(status);
  if (!deps.api) {
    say(NOT_AVAILABLE, true);
    return card;
  }
  const api = deps.api;
  let again: HTMLButtonElement | null = null;
  const offerAgain = () => {
    if (again) return;
    again = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Ask again');
    again.addEventListener('click', ask);
    body.append(again);
  };
  const ask = () => {
    say('Asking whether the checker is ready…', false);
    void api.health().then((h) => {
      if (deps.signal?.aborted) return;
      if (!matches(h)) {
        say(NOT_AVAILABLE, true);
        // No answer (a network error, or the hub restarting) may pass: "Ask again" is offered, or stays with its
        // focus, so the person has a way forward (D-108; AC-74, D-144).
        if (h === null) return offerAgain();
        if (!again) return;
        // Another version is a real "no": the button goes, and focus it had moves to the status line, not to the page (R3.2-2).
        if (doc.activeElement === again) {
          status.setAttribute('tabindex', '-1');
          status.focus();
        }
        again.remove();
        again = null;
        return;
      }
      if (h && !h.capture) {
        // The mount is there but its self-test has not passed: no upload that would be refused (R3.1-8, D-75).
        say(MOUNT_WORDS.unavailable, true);
        offerAgain();
        return;
      }
      const hadFocus = again !== null && doc.activeElement === again;
      const box = dropBox(doc, api, deps);
      body.replaceChildren(box);
      if (hadFocus) (box.querySelector('input[type="file"]') as HTMLInputElement | null)?.focus();
    });
  };
  ask();
  return card;
}

/** The upload box: a file input inside a label that also takes a dropped file. */
function dropBox(doc: Document, api: CheckApi, deps: UploadDeps): HTMLElement {
  const wrap = el(doc, 'div', {});
  const label = el(doc, 'label', { class: 'dropzone' });
  const input = el(doc, 'input', { type: 'file', id: 'pdf-file', accept: 'application/pdf,.pdf', class: 'file-input' });
  label.append(el(doc, 'span', { class: 'drop-words' }, DROP_HERE), el(doc, 'span', { class: 'muted' }, ' Or choose a file: '), input);
  const progress = el(doc, 'div', { class: 'progress', hidden: '' });
  const counter = el(doc, 'span', { class: 'muted counter', 'aria-hidden': 'true' });
  const cancel = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Cancel');
  progress.append(counter, doc.createTextNode(' '), cancel);
  const error = el(doc, 'p', { class: 'notice error', hidden: '' });
  wrap.append(label, progress, error);

  let running: AbortController | null = null;
  const current = () => !deps.signal?.aborted;
  cancel.addEventListener('click', () => running?.abort());

  const start = async (file: File) => {
    // A box kept after its screen ended sends nothing (R3.3-3).
    if (running || !current()) return;
    error.hidden = true;
    if (file.size > UPLOAD_BYTES) {
      error.textContent = MOUNT_WORDS.tooLargeUpload;
      error.hidden = false;
      deps.announce(MOUNT_WORDS.tooLargeUpload);
      return;
    }
    running = new AbortController();
    const mine = running;
    const follow = () => mine.abort();
    deps.signal?.addEventListener('abort', follow, { once: true });
    input.disabled = true;
    label.classList.add('busy');
    progress.hidden = false;
    const now = deps.now ?? Date.now;
    const t0 = now();
    const tick = () => (counter.textContent = `${Math.floor((now() - t0) / 1000)} s`);
    tick();
    const stop = (deps.every ?? ((fn, ms) => {
      const t = setInterval(fn, ms);
      return () => clearInterval(t);
    }))(tick, 1000);
    try {
      const text = await runCheck(api, file, deps.token, { onStage: (s) => {
          if (current()) deps.announce(STAGE_WORDS[s]);
        }, signal: mine.signal, sleep: deps.sleep });
      if (current()) deps.onResult(text, file.name);
    } catch (e) {
      if (!current()) return;
      const words = e instanceof CheckError ? e.message : MOUNT_WORDS.internal;
      error.textContent = words;
      error.hidden = false;
      deps.announce(words);
    } finally {
      // The screen's signal keeps no listener of a check that has ended (R3.2-5).
      deps.signal?.removeEventListener('abort', follow);
      stop();
      running = null;
      input.disabled = false;
      input.value = '';
      label.classList.remove('busy');
      progress.hidden = true;
    }
  };

  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) void start(f);
  });
  label.addEventListener('dragover', (e) => {
    e.preventDefault();
    label.classList.add('over');
  });
  label.addEventListener('dragleave', () => label.classList.remove('over'));
  label.addEventListener('drop', (e) => {
    e.preventDefault();
    label.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f) void start(f);
  });
  return wrap;
}
