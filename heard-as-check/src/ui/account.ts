/**
 * The signed-in person's own screens of milestone 6 (SPEC section 4):
 * - "API keys and CI" (AC-65): create a key (shown once), the list with
 *   label, first 8 characters, created and last used, revoke, and delete a
 *   revoked key (D-25's condition, D-136); the sample workflow to copy and
 *   the script's link (AC-68, AC-69);
 * - "Your data" (AC-62): "Export my data" (one JSON file) and "Delete all my
 *   data" (type DELETE); the account stays;
 * - "What we keep" (AC-64), which a visitor can read too.
 * Every message is text; a late answer for a person who has left is dropped.
 */
import WORKFLOW from '../../public/ci/heard-as-check.yml?raw';
import { DELETE_FAILED, DeleteStopped, EXPORT_FAILED, EXPORT_NAME, stoppedNotice, type DataStore, type DeleteStep } from '../lib/data';
import { failed } from './history';
import { HistoryError } from '../lib/history';
import { checkLabel, KeyError, KEYS_FAILED, MAX_LABEL, type KeyRow, type KeysStore } from '../lib/keys';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export const NO_KEYS = 'No API keys yet.';
export const KEY_SHOWN_ONCE = 'Copy it now: it is shown only once. Add it to your repository as the secret HEARD_AS_CHECK_KEY.';
export const SCRIPT_PATH = 'ci/heard-as-check-ci.mjs';
export const WORKFLOW_PATH = 'ci/heard-as-check.yml';
export { WORKFLOW };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const when = (iso: string | null) => (iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'never');
// A history error of any kind (DeleteStopped and TextRefused included) says its own words (R7.1-3 b).
const said = (e: unknown, general: string) => (e instanceof KeyError || e instanceof HistoryError ? e.message : general);

/** Copies a text; says whether it worked. */
async function copy(doc: Document, text: string): Promise<boolean> {
  try {
    await doc.defaultView?.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** "API keys and CI": loads when opened. `current` is false once the person has left; `onCreated` is told that a key was made (AC-76), and nothing about it. */
export function keysCard(doc: Document, store: KeysStore, current: () => boolean = () => true, onCreated: () => void = () => {}): { el: HTMLElement; reset: () => void } {
  const card = el(doc, 'details', { class: 'card keys' });
  const summary = el(doc, 'summary', {}, 'API keys and CI');
  card.append(summary);
  const body = el(doc, 'div', {});
  const status = el(doc, 'p', { role: 'status', class: 'muted' });
  const shown = el(doc, 'div', { class: 'new-key' });
  const list = el(doc, 'div', { class: 'key-list' });
  let loaded = false;
  let drawing = 0;

  const form = el(doc, 'form', { class: 'key-form' });
  const label = el(doc, 'label', {});
  const input = el(doc, 'input', { type: 'text', name: 'label', maxlength: String(MAX_LABEL), autocomplete: 'off', required: '' });
  label.append(el(doc, 'span', {}, `Label for a new key, for example the repository (1 to ${MAX_LABEL} characters)`), input);
  const create = el(doc, 'button', { type: 'submit', class: 'secondary' }, 'Create key');
  form.append(label, create);

  const draw = async () => {
    const n = ++drawing;
    list.replaceChildren(el(doc, 'p', { class: 'muted', role: 'status' }, 'Loading your API keys…'));
    let rows: KeyRow[];
    try {
      rows = await store.list();
    } catch (e) {
      if (current() && n === drawing) list.replaceChildren(failed(doc, said(e, KEYS_FAILED), () => void draw(), summary));
      return;
    }
    if (!current() || n !== drawing) return;
    if (!rows.length) {
      list.replaceChildren(el(doc, 'p', {}, NO_KEYS));
      return;
    }
    const ul = el(doc, 'ul', { class: 'keys' });
    for (const k of rows) {
      const li = el(doc, 'li', { 'data-key': k.id });
      li.append(
        el(doc, 'p', { class: 'key-head' }, `${k.label}: ${k.prefix}…`),
        el(doc, 'p', { class: 'muted' }, `Created ${when(k.created_at)}; last used ${when(k.last_used_at)}${k.revoked_at ? `; revoked ${when(k.revoked_at)}` : ''}.`),
      );
      const act = el(doc, 'button', { type: 'button', class: 'secondary' }, k.revoked_at ? `Delete the revoked key ${k.label}` : `Revoke ${k.label}`);
      act.addEventListener('click', () => {
        act.disabled = true;
        (k.revoked_at ? store.remove(k.id) : store.revoke(k.id)).then(
          () => {
            if (!current()) return;
            status.textContent = k.revoked_at ? `The revoked key ${k.label} is deleted.` : `${k.label} is revoked: CI checks with it are refused.`;
            void draw();
          },
          (e) => {
            act.disabled = false;
            if (current()) status.textContent = said(e, 'Could not change the key. Try again.');
          },
        );
      });
      li.append(act);
      ul.append(li);
    }
    list.replaceChildren(ul);
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const checked = checkLabel(input.value);
    if ('error' in checked) {
      status.textContent = checked.error;
      return;
    }
    create.disabled = true;
    status.textContent = 'Creating the key…';
    store.create(checked.label).then(
      ({ key, row }) => {
        create.disabled = false;
        if (!current()) return;
        input.value = '';
        status.textContent = `Key ${row.label} created.`;
        onCreated();
        // The key is shown here once, in a read-only field, and is in no other place on the page.
        const field = el(doc, 'input', { type: 'text', readonly: '', class: 'key-value', 'aria-label': `The new key ${row.label}`, spellcheck: 'false', autocomplete: 'off' });
        field.value = key;
        const copyButton = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Copy key');
        const copied = el(doc, 'span', { role: 'status', class: 'muted' });
        copyButton.addEventListener('click', () => void copy(doc, field.value).then((ok) => (copied.textContent = ok ? 'Copied.' : 'Select the key and copy it.')));
        const done = el(doc, 'button', { type: 'button', class: 'secondary' }, 'I have copied it');
        done.addEventListener('click', () => {
          shown.replaceChildren();
          input.focus();
        });
        shown.replaceChildren(el(doc, 'p', { class: 'notice' }, KEY_SHOWN_ONCE), field, copyButton, done, copied);
        field.focus();
        field.select();
        void draw();
      },
      (err) => {
        create.disabled = false;
        if (current()) status.textContent = said(err, 'Could not create the key. Try again.');
      },
    );
  });

  // The script and the sample workflow (AC-68, AC-69).
  const ci = el(doc, 'section', { class: 'ci-howto', 'aria-labelledby': 'ci-howto-heading' });
  // The two files as links of their own, each a 44 px target (AC-73), not words inside a sentence.
  const script = el(doc, 'a', { href: SCRIPT_PATH, download: 'heard-as-check-ci.mjs', class: 'button-link' }, 'Script: heard-as-check-ci.mjs');
  const wf = el(doc, 'a', { href: WORKFLOW_PATH, download: 'heard-as-check.yml', class: 'button-link' }, 'Sample workflow: heard-as-check.yml');
  const intro = el(doc, 'p', {}, 'The CI step is one script with no dependencies. It exits 0 when every file passes, 1 on a new fault and 2 when a file could not be checked. Copy the sample workflow to .github/workflows/ in your repository:');
  const links = el(doc, 'p', { class: 'ci-links' });
  links.append(script, wf);
  const pre = el(doc, 'pre', { class: 'workflow', tabindex: '0', 'aria-label': 'The sample workflow' }, WORKFLOW);
  const copyWf = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Copy workflow');
  const wfStatus = el(doc, 'span', { role: 'status', class: 'muted' });
  copyWf.addEventListener('click', () => void copy(doc, WORKFLOW).then((ok) => (wfStatus.textContent = ok ? 'Copied.' : 'Select the workflow and copy it.')));
  ci.append(el(doc, 'h3', { id: 'ci-howto-heading' }, 'Use it in CI'), intro, links, pre, copyWf, wfStatus, el(doc, 'p', { class: 'muted' }, 'Each check counts in your 20 checks a day: send a small set of PDFs per run. CI runs are always saved, without transcript text.'));

  body.append(el(doc, 'p', { class: 'muted' }, 'A key lets your CI check PDFs for your documents. At most 5 active keys.'), form, shown, status, list, ci);
  card.append(body);
  card.addEventListener('toggle', () => {
    if (card.open && !loaded) {
      loaded = true;
      void draw();
    }
  });
  return {
    el: card,
    // After "Delete all my data": no key is shown, and the list says so.
    reset: () => {
      shown.replaceChildren();
      if (loaded) void draw();
    },
  };
}

/** "Your data": export and delete everything (AC-62). `onDeleted` redraws the other screens' empty states. */
export interface DataCardOpts {
  current?: () => boolean;
  onDeleted?: () => void;
  download?: (name: string, text: string) => void;
  /** The tables a delete of this person's emptied before it stopped, the last time they were here (R6.2-2): shown at once. */
  stopped?: readonly DeleteStep[] | null;
  /** Called when this card's delete stops because the person changed, with the tables it emptied, so the note waits for their return. */
  onStopped?: (done: DeleteStep[]) => void;
}

export function dataCard(doc: Document, store: DataStore, opts: DataCardOpts = {}): HTMLElement {
  const current = opts.current ?? (() => true);
  const card = el(doc, 'details', { class: 'card data' });
  card.append(el(doc, 'summary', {}, 'Your data'));
  const status = el(doc, 'p', { role: 'status', class: 'muted' });
  const exportButton = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Export my data');
  const download =
    opts.download ??
    ((name: string, text: string) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = el(doc, 'a', { href: url, download: name });
      doc.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    });
  exportButton.addEventListener('click', () => {
    exportButton.disabled = true;
    // The stopped-delete note's box is for that note only (R7.1-3 c).
    status.className = 'muted';
    status.textContent = 'Preparing your data…';
    store.exportAll().then(
      (file) => {
        exportButton.disabled = false;
        if (!current()) return;
        download(EXPORT_NAME, `${JSON.stringify(file, null, 2)}\n`);
        status.textContent = `Exported ${count(file.documents.length, 'document')}, ${count(file.runs.length, 'run')} and ${count(file.apiKeys.length, 'API key')} to ${EXPORT_NAME}.`;
      },
      (e) => {
        exportButton.disabled = false;
        if (current()) status.textContent = said(e, EXPORT_FAILED);
      },
    );
  });
  const form = el(doc, 'form', { class: 'delete-all' });
  const label = el(doc, 'label', {});
  const input = el(doc, 'input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
  label.append(el(doc, 'span', {}, 'Type DELETE to delete all your data'), input);
  const del = el(doc, 'button', { type: 'submit', class: 'danger' }, 'Delete all my data');
  form.append(
    el(doc, 'p', {}, 'Deletes every document, saved run and API key of yours. Your account stays; to delete it too, use "Delete my account" in the account menu.'),
    label,
    del,
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim() !== 'DELETE') {
      status.className = 'muted';
      status.textContent = 'Type DELETE in capitals to confirm.';
      input.focus();
      return;
    }
    del.disabled = true;
    status.className = 'muted';
    status.textContent = 'Deleting your data…';
    store.deleteAll(current).then(
      () => {
        del.disabled = false;
        if (!current()) return;
        input.value = '';
        status.textContent = 'All your documents, runs and API keys are deleted. Your account stays.';
        opts.onDeleted?.();
      },
      (err) => {
        del.disabled = false;
        // The person has left: nothing is said here, and the note waits for them (R6.2-2).
        if (err instanceof DeleteStopped) opts.onStopped?.(err.done);
        if (current()) status.textContent = said(err, DELETE_FAILED);
      },
    );
  });
  card.append(exportButton, form, status);
  if (opts.stopped) {
    card.open = true;
    status.className = 'notice';
    status.textContent = stoppedNotice(opts.stopped);
  }
  return card;
}

/** AC-64's text, one fact a line. */
export const WHAT_WE_KEEP: readonly string[] = [
  'Uploads are processed on a HintWise server at Render in Oregon, US, and deleted when the check ends.',
  'The result stays in memory at most 10 minutes: your page fetches it as soon as the check ends.',
  'Nothing is saved unless you press Save.',
  'A saved run holds the file’s sha256 and size, its pages and pages read, the pdf.js, Chromium and veraPDF versions, the verdict, the counts of errors, warnings and viewer quirks, the transcript’s sha256 and line count, and the faults (class, kind, key, severity, page, and at most 60 characters each of the heard and the intended text). It holds no file and no transcript text.',
  '“Keep transcript text”, a switch on each document, adds the transcript’s text (1 MB at most) to that document’s latest 5 saved runs; turning it off removes the text from all its runs.',
  'CI runs are always saved, because the baseline needs them. They never keep transcript text.',
  'Saved runs are stored in Supabase, US East.',
  'To take your data with you, use “Export my data” under Your data; “Delete all my data” there deletes every document, run and key, and “Delete my account” in the account menu deletes all of that too, and your sign-in unless another app on the same sign-in still uses it (it tells you).',
  'Do not upload files that hold student records or other personal data you are not allowed to share.',
];

export function whatWeKeepCard(doc: Document): HTMLElement {
  const card = el(doc, 'details', { class: 'card what-we-keep' });
  card.append(el(doc, 'summary', {}, 'What we keep'));
  const ul = el(doc, 'ul', {});
  for (const line of WHAT_WE_KEEP) ul.append(el(doc, 'li', {}, line));
  card.append(ul);
  return card;
}
