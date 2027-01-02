/**
 * Screen 11, "Import" (US-7: AC-38 to AC-46, AC-48). The file is read in this browser and never sent: the page sends
 * only title names, in POST bodies to /api/search (20 of one kind a call), and, when the person presses "Mark as
 * seen", title ids with their public details, the source and an episode count (AC-45). Nothing is written before that
 * press, and every line of the list can be unticked (AC-44).
 *
 * One object per person shown: the page makes a new one at every change of person, and the old one's work stops at
 * its next step (its ticket no longer holds): no more searches, no writes, nothing drawn (section 5, "Two tabs and a
 * change of person", the import row).
 */
import { h, type Child } from './dom';
import type { Backend } from '../app/backend';
import {
  analyze, decodeFile, EMPTY_FILE, ImportRefusal, ImportRun, MAX_FILE_BYTES, netflixEntries, parseCsv, primeColumns, primeEntries, primeProfiles,
  summary, TOO_LARGE, toSave, type Analysis, type ImportItem, type ImportSource,
} from '../core/imports';
import type { Media, TitleItem } from '../core/title';
import { T } from '../core/words';

/** Below this many titles matched, the summary offers the grid of well-known titles (AC-48). */
export const FEW_MATCHED = 50;

export interface ImportHost {
  backend: Backend | null;
  ticket(): { me: string; gen: number } | null;
  still(t: { me: string; gen: number }): boolean;
  render(): void;
  /** After `session_changed`: read the sign-in again. */
  resync(): void;
  /** After a save: the card and the lists read again. */
  saved(): void;
}

type Phase = 'choose' | 'reading' | 'columns' | 'profiles' | 'searching' | 'stopped' | 'review' | 'saving' | 'done';

/** The file's bytes: `arrayBuffer()` where the browser has it, else a FileReader. */
export function readBytes(file: Blob): Promise<ArrayBuffer> {
  const f = file as Blob & { arrayBuffer?: () => Promise<ArrayBuffer> };
  if (typeof f.arrayBuffer === 'function') return f.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(file);
  });
}

const kindLabel = (k: Media) => (k === 'movie' ? 'Film' : 'Series');
const titleLine = (t: TitleItem) => `${t.name}${t.year ? ` (${t.year})` : ''} · ${kindLabel(t.media)}`;

export class ImportPage {
  private readonly host: ImportHost;
  phase: Phase = 'choose';
  source: ImportSource = 'netflix';
  message = '';
  private rows: string[][] = [];
  private cols = { title: -1, series: -1, profile: -1 };
  private profiles: { name: string; rows: number; on: boolean }[] = [];
  private pickedColumn = -1;
  run: ImportRun | null = null;
  private analysis: Analysis | null = null;
  /** Titles marked as seen by the last "Mark as seen". */
  savedCount = 0;
  /** The search box of each item "Not found", by item number. */
  private boxes = new Map<number, { text: string; results: TitleItem[]; busy: boolean; message: string }>();
  /** Bumped by every new file: work begun for an older one stops. */
  private gen = 0;

  constructor(host: ImportHost) {
    this.host = host;
  }

  /** True while the page holds work of this person's (a file read, a search, a list to check). */
  get busy(): boolean {
    return this.phase !== 'choose' && this.phase !== 'done';
  }

  private live(t: { me: string; gen: number }, gen: number): boolean {
    return this.host.still(t) && this.gen === gen;
  }

  private refuse(message: string): void {
    this.phase = 'choose';
    this.message = message;
    this.run = null;
    this.host.render();
  }

  /** A file chosen (AC-38): read, refused with its message, or grouped and searched. */
  async open(file: Blob): Promise<void> {
    const t = this.host.ticket();
    if (!t) return;
    const gen = (this.gen += 1);
    Object.assign(this, { message: '', run: null, analysis: null, savedCount: 0, boxes: new Map(), pickedColumn: -1 });
    // the size first, before a byte is read
    if (file.size > MAX_FILE_BYTES) return this.refuse(TOO_LARGE);
    this.phase = 'reading';
    this.host.render();
    let bytes: ArrayBuffer;
    try {
      bytes = await readBytes(file);
    } catch {
      if (this.live(t, gen)) this.refuse(T.fileUnreadable);
      return;
    }
    if (!this.live(t, gen)) return;
    try {
      const rows = parseCsv(decodeFile(bytes));
      if (this.source === 'netflix') return void this.start(analyze(netflixEntries(rows)), t, gen);
      if (rows.length < 2) return this.refuse(EMPTY_FILE);
      this.rows = rows;
      this.cols = primeColumns(rows[0]);
      if (this.cols.title < 0) {
        this.phase = 'columns';
        this.host.render();
        return;
      }
      this.afterColumns(t, gen);
    } catch (e) {
      // a refusal says what was expected; anything else unexpected still gives the file input back (R3.1-7)
      return this.refuse(e instanceof ImportRefusal ? e.message : T.fileUnreadable);
    }
  }

  /** Prime Video: the profiles to pick, if the file has a profile column; else the search. */
  private afterColumns(t: { me: string; gen: number }, gen: number): void {
    if (this.cols.profile >= 0) {
      this.profiles = primeProfiles(this.rows, this.cols.profile).map((p) => ({ ...p, on: false }));
      this.phase = 'profiles';
      this.host.render();
      return;
    }
    void this.start(analyze(primeEntries(this.rows, this.cols, null)), t, gen);
  }

  private async start(a: Analysis, t: { me: string; gen: number }, gen: number): Promise<void> {
    this.analysis = a;
    this.run = new ImportRun(a);
    this.rows = [];
    await this.search(t, gen);
  }

  /** The search, from where it stopped (screen 11: "Stopped at n of m. Try again" keeps what was found). */
  private async search(t: { me: string; gen: number }, gen: number): Promise<void> {
    const run = this.run;
    const backend = this.host.backend;
    if (!run || !backend) return;
    this.phase = 'searching';
    this.message = '';
    this.host.render();
    try {
      const ok = await run.run((kind, names) => backend.search(kind, names), () => {
        if (this.live(t, gen)) this.host.render();
      }, () => this.live(t, gen));
      if (!ok || !this.live(t, gen)) return;
      this.phase = 'review';
    } catch {
      if (!this.live(t, gen)) return;
      this.phase = 'stopped';
    }
    this.host.render();
  }

  private retry(): void {
    const t = this.host.ticket();
    if (t) void this.search(t, this.gen);
  }

  /** "Mark as seen" (AC-44): the ticked titles, 100 a call; the source and the episode count go with them. */
  private async save(): Promise<void> {
    const t = this.host.ticket();
    const backend = this.host.backend;
    const run = this.run;
    if (!t || !backend || !run || this.phase !== 'review') return;
    const gen = this.gen;
    const batches = toSave(run.items, this.source);
    this.phase = 'saving';
    this.message = '';
    this.host.render();
    let saved = 0;
    try {
      for (const batch of batches) {
        if (!this.live(t, gen)) return;
        const r = await backend.rpc<{ saved: number }>('import_marks', { p_me: t.me, p_items: batch });
        if (!this.live(t, gen)) return;
        if (!r.ok) {
          this.phase = 'review';
          this.message = r.error === 'too_many' ? T.tooMany : r.error === 'session_changed' ? T.sessionChanged : T.notSaved;
          if (r.error === 'session_changed') this.host.resync();
          if (saved) this.host.saved();
          this.host.render();
          return;
        }
        saved += batch.length;
      }
    } catch {
      if (!this.live(t, gen)) return;
      this.phase = 'review';
      this.message = T.notSaved;
      if (saved) this.host.saved();
      this.host.render();
      return;
    }
    this.savedCount = saved;
    this.phase = 'done';
    this.host.saved();
    this.host.render();
  }

  /** The search box of an item "Not found": films and series of that name. */
  private async searchBox(it: ImportItem): Promise<void> {
    const t = this.host.ticket();
    const backend = this.host.backend;
    const box = this.boxes.get(it.n);
    const gen = this.gen;
    if (!t || !backend || !box || box.busy) return;
    const name = box.text.trim();
    if (!name) return;
    box.busy = true;
    box.message = '';
    this.host.render();
    try {
      const [films, series] = await Promise.all([backend.search('movie', [Array.from(name).slice(0, 300).join('')]), backend.search('tv', [Array.from(name).slice(0, 300).join('')])]);
      if (!this.live(t, gen)) return;
      box.results = [...(films[0] ?? []), ...(series[0] ?? [])];
      if (!box.results.length) box.message = T.noResults;
    } catch {
      if (!this.live(t, gen)) return;
      box.message = T.searchFailed;
    }
    box.busy = false;
    this.host.render();
  }

  private set(it: ImportItem, over: Partial<ImportItem>): void {
    Object.assign(it, over);
    this.host.render();
  }

  // ---- drawing -----------------------------------------------------------------------------------------------------

  view(): Child[] {
    const out: Child[] = [h('h1', {}, 'Bring in what you watched')];
    if (this.phase === 'choose') return [...out, ...this.chooseView()];
    if (this.phase === 'reading') return [...out, h('p', { role: 'status' }, 'Reading')];
    if (this.phase === 'columns') return [...out, this.columnsView()];
    if (this.phase === 'profiles') return [...out, this.profilesView()];
    const run = this.run!;
    if (this.phase === 'searching') return [...out, h('p', { role: 'status' }, `Finding titles: ${run.done} of ${run.total}`)];
    if (this.phase === 'stopped')
      return [...out, h('p', { role: 'alert', class: 'error' }, `Stopped at ${run.done} of ${run.total}. Try again`), h('p', { class: 'muted' }, T.searchKept), h('button', { type: 'button', class: 'button primary', 'data-key': 'import-retry', onclick: () => this.retry() }, T.tryAgain)];
    if (this.phase === 'done') return [...out, ...this.doneView()];
    return [...out, ...this.reviewView()];
  }

  private chooseView(): Child[] {
    const pick = (s: ImportSource, label: string) =>
      h('label', { class: 'switch' }, h('input', { type: 'radio', name: 'import-source', 'data-key': `source-${s}`, value: s, checked: this.source === s, onchange: () => { this.source = s; this.message = ''; this.host.render(); } }), ' ', label);
    const steps = this.source === 'netflix'
      ? h('div', { class: 'panel' },
        h('h2', {}, 'Your Netflix file'),
        h('ol', {}, ...['Open Netflix in a web browser and sign in.', 'Go to Account, then Profiles, and choose your profile.', 'Open Viewing activity.', 'At the bottom of the page, press "Download all". Netflix saves a file called NetflixViewingHistory.csv.'].map((s) => h('li', {}, s))),
        h('p', {}, 'Load only your own profile\'s file, into your own account here. Each of you loads their own.'))
      : h('div', { class: 'panel' },
        h('h2', {}, 'Your Prime Video file'),
        h('p', { class: 'notice' }, 'Made for a format we have not seen yet.'),
        h('p', {}, 'Ask Amazon for your data through "Request My Data" on Amazon\'s website, and choose Prime Video. Third-party guides say the answer can take days or weeks. We found no official description of the file, so this import reads any CSV file that has a column of titles, and asks you which column it is if it cannot tell.'),
        h('p', {}, 'Load only your own viewing, into your own account here. If the file has a column of profiles, you pick yours.'));
    return [
      h('p', {}, 'The file is read here, in this browser, and is not sent anywhere. Only title names go to the film search, and nothing is saved until you press "Mark as seen".'),
      h('fieldset', { class: 'pickers' }, h('legend', {}, 'Where is the file from?'), pick('netflix', 'Netflix'), ' ', pick('prime', 'Prime Video')),
      steps,
      h('label', { for: 'import-file' }, 'Choose a file'),
      ' ',
      h('input', { id: 'import-file', 'data-key': 'import-file', type: 'file', accept: '.csv,text/csv', onchange: (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void this.open(f); } }),
      this.message ? h('p', { role: 'alert', class: 'error' }, this.message) : h('p', { class: 'muted' }, 'Choose a file'),
    ];
  }

  private columnsView(): HTMLElement {
    const header = this.rows[0] ?? [];
    const select = h('select', { id: 'import-column', 'data-key': 'import-column', onchange: (e: Event) => { this.pickedColumn = Number((e.target as HTMLSelectElement).value); } },
      h('option', { value: '-1' }, 'Pick a column'), ...header.map((c, i) => h('option', { value: String(i) }, c || `Column ${i + 1}`)));
    select.value = String(this.pickedColumn);
    return h('section', { class: 'panel' },
      h('p', {}, 'This file has no column we recognise as the title. Its columns are:'),
      h('ul', {}, ...header.map((c, i) => h('li', {}, c || `Column ${i + 1}`))),
      h('label', { for: 'import-column' }, 'Which column holds the title?'), ' ', select,
      h('button', { type: 'button', class: 'button primary', 'data-key': 'import-column-go', onclick: () => {
        if (this.pickedColumn < 0) return;
        const t = this.host.ticket();
        if (!t) return;
        this.cols = { ...this.cols, title: this.pickedColumn };
        this.afterColumns(t, this.gen);
      } }, 'Continue'));
  }

  private profilesView(): HTMLElement {
    return h('section', { class: 'panel' },
      h('fieldset', {}, h('legend', {}, 'Which profiles are yours?'),
        ...this.profiles.map((p, i) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', 'data-key': `profile-${i}`, checked: p.on, onchange: (e: Event) => { p.on = (e.target as HTMLInputElement).checked; this.host.render(); } }), ' ', `${p.name || '(no name)'} (${p.rows} rows)`))),
      h('button', { type: 'button', class: 'button primary', 'data-key': 'import-profiles-go', 'aria-disabled': this.profiles.some((p) => p.on) ? null : 'true', onclick: () => {
        const t = this.host.ticket();
        if (!t || !this.profiles.some((p) => p.on)) return;
        void this.start(analyze(primeEntries(this.rows, this.cols, new Set(this.profiles.filter((p) => p.on).map((p) => p.name)))), t, this.gen);
      } }, 'Continue'));
  }

  private summaryView(): Child[] {
    const s = summary(this.analysis!, this.run!.items);
    return [
      h('ul', { class: 'import-summary', 'aria-label': 'Summary' },
        h('li', {}, `${s.total} rows in the file`),
        h('li', {}, `${s.films} in films found`),
        h('li', {}, `${s.series} in series found`),
        h('li', {}, `${s.check} to check`),
        h('li', {}, `${s.notFound} not found`),
        h('li', {}, `${s.skipped} skipped (rows with no title, and any you skip)`)),
      s.ticked < FEW_MATCHED ? h('p', {}, h('a', { href: '#/rate', class: 'button', 'data-key': 'tap-more' }, 'Tap more from well-known titles')) : null,
    ];
  }

  private reviewView(): Child[] {
    const items = this.run!.items;
    const out: Child[] = [...this.summaryView()];
    const choose = items.filter((i) => i.state === 'choose');
    const episode = items.filter((i) => i.state === 'episode');
    const missing = items.filter((i) => i.state === 'not_found');
    const found = items.filter((i) => i.state === 'matched');
    if (choose.length) out.push(h('section', { class: 'panel', 'aria-labelledby': 'which-h' }, h('h2', { id: 'which-h' }, 'Which one?'),
      h('ul', { class: 'import-list' }, ...choose.map((it) => h('li', { 'data-item': String(it.n) }, h('p', {}, h('strong', {}, it.name)),
        h('div', { class: 'row' }, ...it.choices.map((c, j) => h('button', { type: 'button', class: 'button', 'data-key': `pick-${it.n}-${j}`, onclick: () => this.set(it, { state: 'matched', match: c, kind: c.media, episodes: c.media === 'tv' ? it.episodes ?? 1 : null }) }, titleLine(c))),
          h('button', { type: 'button', class: 'button quiet', 'data-key': `none-${it.n}`, onclick: () => this.set(it, { state: 'not_found' }) }, 'None of these')))))));
    if (episode.length) out.push(h('section', { class: 'panel', 'aria-labelledby': 'episode-h' }, h('h2', { id: 'episode-h' }, 'Episodes?'),
      h('ul', { class: 'import-list' }, ...episode.map((it) => h('li', { 'data-item': String(it.n) }, h('p', {}, h('strong', {}, it.name), ': ', `An episode of ${it.series!.name}, or not?`),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'button', 'data-key': `ep-yes-${it.n}`, onclick: () => this.set(it, { state: 'matched', match: it.series, kind: 'tv', episodes: 1 }) }, `Yes, an episode of ${it.series!.name}`),
          h('button', { type: 'button', class: 'button quiet', 'data-key': `ep-no-${it.n}`, onclick: () => this.set(it, { state: 'not_found' }) }, 'No')))))));
    if (missing.length) out.push(h('section', { class: 'panel', 'aria-labelledby': 'missing-h' }, h('h2', { id: 'missing-h' }, 'Not found'),
      h('ul', { class: 'import-list' }, ...missing.map((it) => this.missingRow(it)))));
    out.push(h('section', { class: 'panel', 'aria-labelledby': 'found-h' }, h('h2', { id: 'found-h' }, 'Found'),
      found.length ? h('p', {}, 'Untick any that are wrong. Marking them as seen sets no rating; you rate them afterwards.') : h('p', {}, 'Nothing found yet.'),
      h('ul', { class: 'import-list' }, ...found.map((it) => h('li', { 'data-item': String(it.n) },
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', 'data-key': `tick-${it.n}`, checked: it.tick, onchange: (e: Event) => { it.tick = (e.target as HTMLInputElement).checked; this.host.render(); } }), ' ',
          titleLine(it.match!), it.match!.media === 'tv' && it.episodes ? ` · ${it.episodes} episode${it.episodes === 1 ? '' : 's'}` : '',
          it.name.toLowerCase() !== it.match!.name.toLowerCase() ? h('span', { class: 'muted small' }, ` (in the file: ${it.name})`) : null)))),
      h('button', { type: 'button', class: 'button primary', 'data-key': 'import-save', 'aria-disabled': this.phase === 'saving' ? 'true' : null, onclick: () => void this.save() }, this.phase === 'saving' ? 'Saving' : 'Mark as seen'),
      this.message ? h('p', { role: 'alert', class: 'error' }, this.message) : null));
    return out;
  }

  private missingRow(it: ImportItem): HTMLElement {
    const box = this.boxes.get(it.n) ?? { text: it.name, results: [], busy: false, message: '' };
    this.boxes.set(it.n, box);
    const id = `find-${it.n}`;
    return h('li', { 'data-item': String(it.n) },
      h('p', {}, h('strong', {}, it.name)),
      h('form', { class: 'row', onsubmit: (e: Event) => { e.preventDefault(); void this.searchBox(it); } },
        h('label', { for: id, class: 'small' }, 'Search for it'),
        h('input', { id, 'data-key': id, type: 'search', value: box.text, oninput: (e: Event) => { box.text = (e.target as HTMLInputElement).value; } }),
        h('button', { type: 'submit', class: 'button', 'data-key': `find-go-${it.n}`, 'aria-disabled': box.busy ? 'true' : null }, box.busy ? 'Searching' : 'Search'),
        h('button', { type: 'button', class: 'button quiet', 'data-key': `skip-${it.n}`, onclick: () => this.set(it, { state: 'skipped' }) }, 'Skip')),
      box.message ? h('p', { class: 'muted', role: 'status' }, box.message) : null,
      box.results.length ? h('div', { class: 'row' }, ...box.results.map((c, j) => h('button', { type: 'button', class: 'button', 'data-key': `found-${it.n}-${j}`, onclick: () => this.set(it, { state: 'matched', match: c, kind: c.media, episodes: c.media === 'tv' ? it.episodes ?? 1 : null }) }, titleLine(c)))) : null);
  }

  private doneView(): Child[] {
    return [
      h('p', { role: 'status' }, `Marked ${this.savedCount} title${this.savedCount === 1 ? '' : 's'} as seen. Nothing is rated yet: rate them when you like.`),
      h('p', {}, h('a', { href: '#/card', class: 'button primary', 'data-key': 'import-rate' }, 'Rate them')),
      this.savedCount < FEW_MATCHED ? h('p', {}, h('a', { href: '#/rate', class: 'button', 'data-key': 'tap-more' }, 'Tap more from well-known titles')) : null,
      h('button', { type: 'button', class: 'button quiet', 'data-key': 'import-again', onclick: () => { Object.assign(this, { phase: 'choose', run: null, analysis: null, message: '' }); this.host.render(); } }, 'Import another file'),
    ];
  }
}
