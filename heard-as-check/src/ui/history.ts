/**
 * History on the page (AC-57 to AC-60): "Save to history" under a result, and
 * "Your documents" with each document's runs, the comparison of two runs and
 * the baseline. Nothing is written until the person chooses "Save to history"
 * and names the document (AC-57). Every message is text. DECISIONS.md D-125.
 */
import { checkName, compareRuns, describeRuns, KEPT_RUNS, MAX_NAME, MAX_TEXT_BYTES, PAGE_SIZE, runInput, savedFaults, textBytes, transcriptBody, viewerNotice, type Comparison, type DocumentRow, type RunRow, type SavedFault } from '../core/history';
import { diff, hunks } from '../core/diff';
import { FAULT_CLASSES } from '../core/faults';
import type { ResultObject } from '../core/report';
import { PINNED_SINCE, PINNED_VIEWER } from '../core/viewer';
import { HISTORY_FAILED, HistoryError, RUN_GONE, SIGN_IN_AGAIN, TEXT_TOO_LONG, TextRefused, type HistoryStore } from '../lib/history';
import { SESSION_ENDED } from '../core/text';
import { sha256Hex } from '../lib/sha256';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The words of the empty states (SPEC section 4). */
export const NO_DOCUMENTS = 'No documents yet. Check a PDF and save it.';
export const NO_RUNS = 'No runs yet. Check a PDF and save it here.';

export { sha256Hex } from '../lib/sha256';

/**
 * A list's error state (SPEC section 4; AC-74): the words, and a way forward. "Try again" reloads the list;
 * an ended session has none, since signing in again (at the top right) is the way forward and the words say so.
 */
export function failed(doc: Document, words: string, retry: () => void, focusAfter?: HTMLElement): HTMLElement {
  const box = el(doc, 'div', { class: 'failed' });
  box.append(el(doc, 'p', { class: 'notice error', role: 'alert' }, words));
  if (words !== SIGN_IN_AGAIN) {
    const again = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Try again');
    again.addEventListener('click', () => {
      // The retry replaces this box: the focus first goes to an element that stays (the card's summary), so a
      // keyboard or screen-reader user keeps their place (R7.1-2, the class of R5.3-2).
      if (focusAfter && doc.activeElement === again) focusAfter.focus();
      retry();
    });
    box.append(again);
  }
  return box;
}

const message = (e: unknown, general: string) => (e instanceof HistoryError ? e.message : general);

export interface SaveDeps {
  store: HistoryStore;
  /** Called after a save, with the document it went to (the documents list refreshes). */
  onSaved?: (doc: DocumentRow) => void;
  /** False once the person who checked has signed out or changed: nothing is saved for anyone else (R3.1-4). */
  current?: () => boolean;
}

/** "Save to history": a button that opens a name field; the run is written only on "Save". */
export function saveForm(doc: Document, result: ResultObject, deps: SaveDeps): HTMLElement {
  const box = el(doc, 'div', { class: 'save' });
  const open = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Save to history');
  const form = el(doc, 'form', { class: 'save-form', hidden: '' });
  const label = el(doc, 'label', {});
  const input = el(doc, 'input', { type: 'text', name: 'document', maxlength: String(MAX_NAME), autocomplete: 'off', required: '' });
  label.append(el(doc, 'span', {}, `Document name (1 to ${MAX_NAME} characters)`), input);
  const submit = el(doc, 'button', { type: 'submit', class: 'secondary' }, 'Save');
  form.append(label, submit);
  const status = el(doc, 'p', { role: 'status', class: 'muted' });
  box.append(open, form, status);
  const s = savedFaults(result);
  open.addEventListener('click', () => {
    form.hidden = false;
    open.hidden = true;
    input.focus();
  });
  let busy = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    const checked = checkName(input.value);
    if ('error' in checked) {
      status.textContent = checked.error;
      return;
    }
    busy = true;
    submit.disabled = true;
    status.textContent = 'Saving…';
    void (async () => {
      try {
        const body = transcriptBody(result);
        const sha = await sha256Hex(body);
        if (deps.current && !deps.current()) return;
        const gone = () => deps.current !== undefined && !deps.current();
        let found = await deps.store.findDocument(checked.name);
        if (gone()) return;
        found ??= await deps.store.createDocument(checked.name);
        if (gone()) return;
        // The text goes with the run only when the document keeps it (AC-61), and only up to 1 MB: past that the
        // run is saved without it, and the page says so (the column refuses it, AC-9).
        const run = runInput(result, found.id, sha);
        let tooLong = found.keep_text === true && textBytes(body) > MAX_TEXT_BYTES;
        if (found.keep_text && !tooLong) run.transcript = body;
        try {
          await deps.store.addRun(run);
        } catch (e) {
          // The database counts the text over 1 MB where the page did not: the run is sent again without it, as the words say.
          if (!(e instanceof TextRefused) || run.transcript === undefined) throw e;
          if (gone()) return;
          delete run.transcript;
          tooLong = true;
          await deps.store.addRun(run);
        }
        form.hidden = true;
        // The same result can go to another document too (R5.1-6).
        open.textContent = 'Save to another document';
        open.hidden = false;
        input.value = '';
        status.textContent = (s.kept < s.of ? `Saved to "${found.name}" (the first ${s.kept} of ${s.of} faults).` : `Saved to "${found.name}".`) + (tooLong ? ` ${TEXT_TOO_LONG}` : '');
        deps.onSaved?.(found);
      } catch (err) {
        // An ended session says that the result stays on the page (SPEC section 4, Result).
        const words = message(err, 'Could not save this run. Try again.');
        status.textContent = words === SIGN_IN_AGAIN ? SESSION_ENDED : words;
      } finally {
        busy = false;
        submit.disabled = false;
      }
    })();
  });
  return box;
}

/**
 * "Your documents": the Documents page and, below it, one document's page. Loads when opened, or at once with
 * `preload` (the page does, at sign-in): the list is then drawn inside the closed card before the person opens
 * it, so opening it moves the cards below only in the instant of the click (AC-71, Manager's M7 REJECT, D-155).
 */
export function documentsCard(doc: Document, store: HistoryStore, current: () => boolean = () => true, opts: { preload?: boolean } = {}): { el: HTMLElement; refresh: () => void; reset: () => void } {
  const card = el(doc, 'details', { class: 'card history' });
  const summary = el(doc, 'summary', {}, 'Your documents');
  const body = el(doc, 'div', {});
  card.append(summary, body);
  let page = 0;
  let loaded = false;
  const docView = el(doc, 'div', { class: 'document' });
  // The open document and its page of runs, and the runs chosen for a comparison, kept across its pages (R5.1-2).
  let open: { d: DocumentRow; page: number } | null = null;
  const chosen = new Map<string, RunRow>();
  let opening = 0;
  // Only the latest comparison draws, and only on the page that is still shown (R5.3-3, D-137).
  const comparing = { n: 0 };

  // `quiet`: a list already drawn stays until the new one is ready (a refresh after a save), so nothing jumps meanwhile.
  const load = async (quiet = false) => {
    loaded = true;
    if (!quiet || !body.querySelector('.documents')) body.replaceChildren(el(doc, 'p', { class: 'muted', role: 'status' }, 'Loading your documents…'));
    try {
      const got = await store.documents(page);
      if (!current()) return;
      if (!got.rows.length && page === 0) {
        body.replaceChildren(el(doc, 'p', {}, NO_DOCUMENTS));
        return;
      }
      const latest = await store.latestRuns(got.rows.map((d) => d.id));
      if (!current()) return;
      // One notice per older pair the latest runs were read with (AC-58).
      const notices = new Set<string>();
      for (const r of latest.values()) {
        const n = viewerNotice(r, PINNED_VIEWER, PINNED_SINCE);
        if (n) notices.add(n);
      }
      const frag = doc.createDocumentFragment();
      for (const n of notices) frag.append(el(doc, 'p', { class: 'notice' }, n));
      const ul = el(doc, 'ul', { class: 'documents' });
      for (const d of got.rows) {
        const li = el(doc, 'li', {});
        const b = el(doc, 'button', { type: 'button', class: 'secondary' }, d.name);
        b.addEventListener('click', () => void openDocument(d));
        const r = latest.get(d.id);
        li.append(b, el(doc, 'p', { class: 'muted' }, r ? `Last run: ${r.verdict}; ${r.error_count} ${r.error_count === 1 ? 'error' : 'errors'}, ${r.warning_count} ${r.warning_count === 1 ? 'warning' : 'warnings'}` : NO_RUNS));
        ul.append(li);
      }
      frag.append(ul, pager(got.more, (to) => {
        page = to;
        void load();
      }), docView);
      body.replaceChildren(frag);
    } catch (e) {
      if (current()) body.replaceChildren(failed(doc, message(e, HISTORY_FAILED), () => void load(), summary));
    }
  };

  const pager = (more: boolean, go: (page: number) => void, at = () => page) => {
    const bar = el(doc, 'p', { class: 'history-actions' });
    if (at() > 0) {
      const prev = el(doc, 'button', { type: 'button', class: 'secondary' }, `Previous ${PAGE_SIZE}`);
      prev.addEventListener('click', () => go(at() - 1));
      bar.append(prev);
    }
    if (more) {
      const next = el(doc, 'button', { type: 'button', class: 'secondary' }, `Next ${PAGE_SIZE}`);
      next.addEventListener('click', () => go(at() + 1));
      bar.append(next);
    }
    return bar;
  };

  const openDocument = async (d: DocumentRow, runPage = 0, focus = true) => {
    // Only the latest call draws: an earlier answer that arrives late is dropped (R5.2-3, D-130).
    const n = ++opening;
    comparing.n++;
    // Another document: the runs chosen for the last one are dropped.
    if (open?.d.id !== d.id) chosen.clear();
    open = { d, page: runPage };
    docView.replaceChildren(el(doc, 'p', { class: 'muted', role: 'status' }, 'Loading runs…'));
    try {
      const got = await store.runs(d.id, runPage);
      if (!current() || n !== opening) return;
      docView.replaceChildren(documentPage(doc, d, got, store, {
        page: runPage,
        go: (p) => void openDocument(d, p),
        reload: () => void openDocument(d, runPage),
        pager,
        current,
        chosen,
        comparing,
        changed: (next) => {
          // Renamed: the list again, and this page under the new name; deleted: the list again, nothing open.
          void load();
          if (next) void openDocument(next, runPage, false);
          else {
            open = null;
            chosen.clear();
            opening++;
            docView.replaceChildren(el(doc, 'p', { role: 'status', class: 'muted' }, 'The document and its runs are deleted.'));
          }
        },
      }));
      if (focus) (docView.querySelector('h3') as HTMLElement | null)?.focus();
    } catch (e) {
      if (current() && n === opening) docView.replaceChildren(failed(doc, message(e, HISTORY_FAILED), () => void openDocument(d, runPage), summary));
    }
  };

  card.addEventListener('toggle', () => {
    if (card.open && !loaded) void load();
  });
  if (opts.preload) void load();
  return {
    el: card,
    // After a save: the list again, and the open document's runs again, so the new run shows (R5.1-6).
    refresh: () => {
      if (!loaded) return;
      void load(true);
      if (open) void openDocument(open.d, open.page, false);
    },
    // After "Delete all my data": nothing is open, the list shows its empty state (AC-62).
    reset: () => {
      open = null;
      chosen.clear();
      opening++;
      comparing.n++;
      docView.replaceChildren();
      if (loaded) void load();
    },
  };
}

interface DocDeps {
  page: number;
  go: (page: number) => void;
  reload: () => void;
  pager: (more: boolean, go: (page: number) => void, at?: () => number) => HTMLElement;
  current: () => boolean;
  /** The runs chosen for a comparison, kept across the document's pages (at most two). */
  chosen: Map<string, RunRow>;
  /** The latest comparison's number (R5.3-3). */
  comparing: { n: number };
  /** After a rename (the new row) or a delete (null). */
  changed: (next: DocumentRow | null) => void;
}

interface CompareDeps {
  /** True while this comparison is the latest one asked for, on the page still shown (R5.3-3). */
  current: () => boolean;
  status: HTMLElement;
  out: HTMLElement;
  /** Drops a run that is no longer saved from the chosen runs, and redraws their count and boxes. */
  gone: (id: string) => void;
}

/** Two runs compared, with their faults and kept text fetched for just those two (R5.1-7). */
async function compareTwo(doc: Document, store: HistoryStore, a: RunRow, b: RunRow, { current, status, out, gone }: CompareDeps) {
  let got: Map<string, { faults: SavedFault[]; transcript: string | null }>;
  try {
    got = await store.details([a.id, b.id]);
  } catch (e) {
    if (current()) status.textContent = message(e, HISTORY_FAILED);
    return;
  }
  if (!current()) return;
  // A run trimmed or deleted since it was listed: no comparison against nothing (R5.2-2, D-130).
  const missing = [a, b].filter((r) => !got.has(r.id));
  if (missing.length) {
    for (const r of missing) gone(r.id);
    out.replaceChildren();
    status.textContent = RUN_GONE;
    return;
  }
  const full = (r: RunRow): RunRow => ({ ...r, faults: got.get(r.id)?.faults ?? [] });
  const c = compareRuns(full(a), full(b));
  out.replaceChildren(comparisonView(doc, c, got.get(c.older.id)?.transcript ?? null, got.get(c.newer.id)?.transcript ?? null));
  (out.querySelector('h4') as HTMLElement | null)?.focus();
}

/** Words of the document's settings (AC-61; SPEC section 4, Document: the switch, rename and delete). */
export const KEEP_TEXT_LABEL = 'Keep transcript text';
export const KEEP_TEXT_HINT = `From now on each saved run of this document keeps its transcript text (1 MB at most), for the latest ${KEPT_RUNS} runs. Turning it off removes the text of every run of this document.`;

/** The switch "Keep transcript text", rename and delete, for one document. */
function documentSettings(doc: Document, d: DocumentRow, store: HistoryStore, deps: DocDeps): HTMLElement {
  const box = el(doc, 'div', { class: 'document-settings' });
  const status = el(doc, 'p', { role: 'status', class: 'muted' });
  const keepLabel = el(doc, 'label', { class: 'switch' });
  const keep = el(doc, 'input', { type: 'checkbox', role: 'switch', 'aria-describedby': `keep-hint-${d.id}` });
  keep.checked = d.keep_text === true;
  keep.setAttribute('aria-checked', String(keep.checked));
  keepLabel.append(keep, doc.createTextNode(` ${KEEP_TEXT_LABEL}`));
  const hint = el(doc, 'p', { class: 'muted', id: `keep-hint-${d.id}` }, KEEP_TEXT_HINT);
  keep.addEventListener('change', () => {
    const on = keep.checked;
    keep.disabled = true;
    store.setKeepText(d.id, on).then(
      () => {
        if (!deps.current()) return;
        d.keep_text = on;
        keep.disabled = false;
        keep.setAttribute('aria-checked', String(on));
        status.textContent = on ? 'Transcript text is kept from the next saved run.' : 'Transcript text is not kept, and the text of every run of this document is removed.';
      },
      (e) => {
        if (!deps.current()) return;
        keep.checked = !on;
        keep.disabled = false;
        status.textContent = message(e, 'Could not change that setting. Try again.');
      },
    );
  });

  const rename = el(doc, 'details', { class: 'rename' });
  rename.append(el(doc, 'summary', {}, 'Rename'));
  const form = el(doc, 'form', {});
  const nameLabel = el(doc, 'label', {});
  const input = el(doc, 'input', { type: 'text', maxlength: String(MAX_NAME), autocomplete: 'off', required: '' });
  input.value = d.name;
  nameLabel.append(el(doc, 'span', {}, `New name (1 to ${MAX_NAME} characters)`), input);
  form.append(nameLabel, el(doc, 'button', { type: 'submit', class: 'secondary' }, 'Rename'));
  rename.append(form);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const checked = checkName(input.value);
    if ('error' in checked) {
      status.textContent = checked.error;
      return;
    }
    store.renameDocument(d.id, checked.name).then(
      (next) => deps.current() && deps.changed(next),
      (err) => deps.current() && (status.textContent = message(err, 'Could not rename the document. Try again.')),
    );
  });

  const del = el(doc, 'details', { class: 'delete-document' });
  del.append(el(doc, 'summary', {}, 'Delete this document'));
  const confirm = el(doc, 'button', { type: 'button', class: 'danger' }, `Delete "${d.name}" and all its runs`);
  del.append(el(doc, 'p', {}, 'This cannot be undone.'), confirm);
  confirm.addEventListener('click', () => {
    confirm.disabled = true;
    store.deleteDocument(d.id).then(
      () => deps.current() && deps.changed(null),
      (err) => {
        confirm.disabled = false;
        if (deps.current()) status.textContent = message(err, 'Could not delete the document. Try again.');
      },
    );
  });
  box.append(keepLabel, hint, rename, del, status);
  return box;
}

/** One document's page (AC-58 to AC-60): its runs newest first, compare and baseline. */
function documentPage(doc: Document, d: DocumentRow, got: { rows: RunRow[]; more: boolean; before: RunRow | null }, store: HistoryStore, deps: DocDeps): DocumentFragment {
  const frag = doc.createDocumentFragment();
  frag.append(el(doc, 'h3', { tabindex: '-1' }, d.name));
  if (!got.rows.length) {
    frag.append(el(doc, 'p', {}, NO_RUNS), documentSettings(doc, d, store, deps));
    return frag;
  }
  const status = el(doc, 'p', { role: 'status', class: 'muted' });
  const picked = deps.chosen;
  const count = el(doc, 'span', { class: 'muted chosen-count' });
  const clear = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Clear chosen runs');
  const showCount = () => {
    count.textContent = `${picked.size} chosen`;
    clear.hidden = picked.size === 0;
  };
  const out = el(doc, 'div', { class: 'comparison' });
  const redraw = () => {
    for (const box of ul.querySelectorAll<HTMLInputElement>('.compare-pick')) box.checked = picked.has(box.closest('li')!.dataset.run!);
    showCount();
  };
  // Each comparison takes the next number; its answer draws only while it is still the latest (R5.3-3).
  const cmp = (): CompareDeps => {
    const n = ++deps.comparing.n;
    return {
      current: () => deps.current() && n === deps.comparing.n,
      status,
      out,
      gone: (id) => {
        picked.delete(id);
        redraw();
      },
    };
  };
  clear.addEventListener('click', () => {
    picked.clear();
    // Focus moves to a control that stays before this button hides itself, and the change is said (R5.3-2).
    compare.focus();
    status.textContent = 'No runs are chosen.';
    redraw();
  });
  const ul = el(doc, 'ul', { class: 'runs' });
  for (const line of describeRuns(got.rows, got.before)) {
    const r = line.run;
    const li = el(doc, 'li', { 'data-run': r.id });
    const head = el(doc, 'div', { class: 'run-head' });
    const pick = el(doc, 'input', { type: 'checkbox', class: 'compare-pick', 'aria-label': `Compare the run of ${line.date}` });
    pick.checked = picked.has(r.id);
    pick.addEventListener('change', () => {
      if (pick.checked && picked.size >= 2) {
        pick.checked = false;
        status.textContent = 'Two runs are chosen. Clear one to choose another.';
        return;
      }
      if (pick.checked) picked.set(r.id, r);
      else picked.delete(r.id);
      status.textContent = '';
      showCount();
    });
    const pickLabel = el(doc, 'label', { class: 'run-pick' });
    pickLabel.append(pick, doc.createTextNode(`${line.date}, ${line.source}, file ${line.hash}`));
    head.append(pickLabel);
    if (r.is_baseline) head.append(el(doc, 'strong', {}, 'Baseline'));
    else {
      const base = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Use this run as the baseline');
      base.addEventListener('click', () => {
        base.disabled = true;
        store.setBaseline(r.id).then(
          () => deps.current() && deps.reload(),
          (e) => {
            base.disabled = false;
            status.textContent = message(e, 'Could not set the baseline. Try again.');
          },
        );
      });
      // The comparison CI makes (M6), in one step, wherever the baseline is in the list (AC-59).
      const withBase = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Compare with the baseline');
      withBase.addEventListener('click', () => {
        status.textContent = '';
        const c = cmp();
        void (async () => {
          let b: RunRow | null;
          try {
            b = await store.baseline(d.id);
          } catch (e) {
            if (deps.current()) status.textContent = message(e, HISTORY_FAILED);
            return;
          }
          if (!c.current()) return;
          if (!b) {
            status.textContent = 'This document has no baseline.';
            return;
          }
          await compareTwo(doc, store, r, b, c);
        })();
      });
      head.append(base, withBase);
    }
    li.append(head, el(doc, 'p', {}, `${r.verdict}. ${line.counts}.`));
    const flags = [line.transcriptChanged ? 'Transcript changed' : null, line.viewerChanged].filter((x): x is string => x !== null);
    if (flags.length) li.append(el(doc, 'p', { class: 'run-flags' }, flags.join('. ')));
    ul.append(li);
  }
  const compare = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Compare the two chosen runs');
  compare.addEventListener('click', () => {
    if (picked.size !== 2) {
      status.textContent = 'Choose exactly two runs to compare. They may be on different pages.';
      return;
    }
    const [a, b] = [...picked.values()];
    status.textContent = '';
    void compareTwo(doc, store, a, b, cmp());
  });
  const actions = el(doc, 'p', { class: 'history-actions' });
  showCount();
  actions.append(compare, doc.createTextNode(' '), count, doc.createTextNode(' '), clear);
  frag.append(ul, deps.pager(got.more, deps.go, () => deps.page), actions, status, out, documentSettings(doc, d, store, deps));
  return frag;
}

/** At most this many lines of a kept transcript are compared (AC-38's bound). */
const COMPARED_LINES = 5000;

/** Two runs compared (AC-59). */
export function comparisonView(doc: Document, c: Comparison, olderText: string | null, newerText: string | null): DocumentFragment {
  const frag = doc.createDocumentFragment();
  const when = (r: RunRow) => r.created_at.slice(0, 16).replace('T', ' ');
  frag.append(el(doc, 'h4', { tabindex: '-1' }, `Run of ${when(c.newer)} UTC against run of ${when(c.older)} UTC`));
  if (c.sameFileNote) frag.append(el(doc, 'p', { class: 'notice' }, c.sameFileNote));
  const group = (title: string, list: SavedFault[]) => {
    const s = el(doc, 'section', { class: 'fault-group' });
    s.append(el(doc, 'h5', {}, `${title} (${list.length})`));
    if (!list.length) s.append(el(doc, 'p', {}, 'None.'));
    else {
      const ul = el(doc, 'ul', { class: 'faults' });
      for (const f of list) ul.append(el(doc, 'li', {}, `${FAULT_CLASSES[f.class]?.title ?? f.class} (${f.severity}), page ${f.page}: heard ${f.heard ? `“${f.heard}”` : 'nothing'}; intended ${f.intended ? `“${f.intended}”` : 'nothing'}`));
      s.append(ul);
    }
    return s;
  };
  frag.append(group('New', c.new), group('Fixed', c.fixed), group('Unchanged', c.unchanged));
  if (olderText !== null && newerText !== null) {
    const a = olderText.split('\n').slice(0, COMPARED_LINES);
    const b = newerText.split('\n').slice(0, COMPARED_LINES);
    const d = diff(a, b);
    const s = el(doc, 'section', { class: 'fault-group' });
    s.append(el(doc, 'h5', {}, 'Transcript difference'));
    const ul = el(doc, 'ul', { class: 'transcript' });
    for (const h of hunks(d.pairs, a.length, b.length)) {
      for (const line of a.slice(h.aFrom, h.aTo)) ul.append(el(doc, 'li', {}, `Removed: ${line}`));
      for (const line of b.slice(h.bFrom, h.bTo)) ul.append(el(doc, 'li', {}, `Added: ${line}`));
    }
    if (!ul.childElementCount) ul.append(el(doc, 'li', {}, 'The two transcripts are the same.'));
    s.append(ul);
    frag.append(s);
  } else frag.append(el(doc, 'p', { class: 'muted' }, 'The transcript difference is shown only when both runs kept their transcript text.'));
  return frag;
}
