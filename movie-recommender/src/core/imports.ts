/**
 * Reading a viewing-history file in the browser (US-7; SPEC.md section 5, "Reading files and TMDB"; spec/netflix-
 * format.md). Nothing here sends anything: the page reads the file, this module turns it into the names to search,
 * and the matching rules of AC-41 and AC-43 turn the search's answers into a list the person checks before anything
 * is saved (AC-44). Every step is linear in the size of the file: one pass of a character-by-character CSV reader, no
 * pattern run over a whole line, and names compared by position (AC-38).
 *
 * - Netflix "Download All": header `Title,Date`, quoted fields, US short dates (never read), with or without a byte
 *   order mark, LF or CRLF (AC-38).
 * - Prime Video (AC-46), made for a format not yet seen: any column order and extra columns; the title, series and
 *   profile columns found by name through a Map (never an object keyed by the file's text, PLAN.md); a column picker
 *   when no title column is recognised.
 */
import { exactMatches, normName } from './match';
import type { Media, TitleItem } from './title';

export type ImportSource = 'netflix' | 'prime';

/** The largest file read, in bytes, and the most rows (AC-38). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 50_000;
/** The longest name sent to the search (the function takes 1 to 300 characters, AC-51). */
export const MAX_QUERY_CHARS = 300;

export const NOT_UTF8 = 'This file is not in UTF-8. Use the file as Netflix (or Amazon) sent it, or save it as CSV UTF-8.';
export const TOO_LARGE = 'This file is too large. The import reads a file of at most 5 MB and 50,000 rows, as a viewing history from Netflix or Amazon is.';
export const NO_TITLE = 'This file has no "Title" column. Netflix\'s viewing activity file ("Download all") starts with the line Title,Date.';
export const EMPTY_FILE = 'This file holds no rows. Netflix\'s viewing activity file ("Download all") starts with the line Title,Date, then one row for each title watched.';

/** A file refused, with the message that says what was expected. */
export class ImportRefusal extends Error {}

/** The file's bytes as text: UTF-8, a byte order mark dropped; a file that is not UTF-8 is refused (AC-38). */
export function decodeFile(bytes: ArrayBuffer | Uint8Array): string {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new ImportRefusal(TOO_LARGE);
  const text = new TextDecoder('utf-8').decode(bytes);
  if (text.includes('\uFFFD')) throw new ImportRefusal(NOT_UTF8);
  return text;
}

/**
 * The rows of a CSV text: fields split at commas outside double quotes, `""` inside quotes for one quote, rows ended
 * by LF, CRLF or CR. Blank lines are dropped. One pass over the characters. Refused past `maxRows` rows after the
 * header.
 */
export function parseCsv(text: string, maxRows = MAX_ROWS): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  let start = i;
  const endRow = () => {
    row.push(field);
    if (row.length > 1 || row[0] !== '') {
      rows.push(row);
      if (rows.length > maxRows + 1) throw new ImportRefusal(TOO_LARGE);
    }
    row = [];
    field = '';
  };
  while (i < n) {
    const c = text.charCodeAt(i);
    if (quoted) {
      if (c === 34) {
        if (text.charCodeAt(i + 1) === 34) {
          field += text.slice(start, i + 1);
          i += 2;
          start = i;
          continue;
        }
        field += text.slice(start, i);
        quoted = false;
        i += 1;
        start = i;
        continue;
      }
      i += 1;
      continue;
    }
    if (c === 34 && i === start && field === '') {
      quoted = true;
      i += 1;
      start = i;
      continue;
    }
    if (c === 44 || c === 10 || c === 13) {
      field += text.slice(start, i);
      if (c === 44) {
        row.push(field);
        field = '';
      } else {
        endRow();
        if (c === 13 && text.charCodeAt(i + 1) === 10) i += 1;
      }
      i += 1;
      start = i;
      continue;
    }
    i += 1;
  }
  field += text.slice(start, i);
  if (field !== '' || row.length) endRow();
  return rows;
}

/** One watched row, as the analysis reads it: the title, and (Prime Video) the series column's value. */
export interface Entry {
  title: string;
  series?: string;
}

/** Header names, with case, spaces and underscores ignored, for each column the Prime Video import looks for (AC-46). */
export const PRIME_COLUMNS: ReadonlyMap<string, 'title' | 'series' | 'profile'> = new Map([
  ['title', 'title'], ['videotitle', 'title'], ['contenttitle', 'title'], ['titlename', 'title'],
  ['series', 'series'], ['seriestitle', 'series'], ['seasontitle', 'series'], ['show', 'series'],
  ['profile', 'profile'], ['profilename', 'profile'],
] as const);

const headerKey = (s: string) => s.toLowerCase().replace(/[\s_]+/g, '');

/** Where the Prime Video columns are in a header row; -1 for a column not found. */
export function primeColumns(header: readonly string[]): { title: number; series: number; profile: number } {
  const out = { title: -1, series: -1, profile: -1 };
  header.forEach((h, i) => {
    const role = PRIME_COLUMNS.get(headerKey(h.trim()));
    if (role && out[role] < 0) out[role] = i;
  });
  return out;
}

/** Netflix's rows: the `Title` column of a file (case and spaces around it ignored); refused without one. */
export function netflixEntries(rows: string[][]): Entry[] {
  if (!rows.length) throw new ImportRefusal(EMPTY_FILE);
  const col = rows[0].findIndex((h) => h.trim().toLowerCase() === 'title');
  if (col < 0) throw new ImportRefusal(NO_TITLE);
  return rows.slice(1).map((r) => ({ title: r[col] ?? '' }));
}

/** Prime Video's rows, once the title column is known and (where there is a profile column) the profiles picked. */
export function primeEntries(rows: string[][], cols: { title: number; series: number; profile: number }, profiles: ReadonlySet<string> | null): Entry[] {
  const out: Entry[] = [];
  for (const r of rows.slice(1)) {
    if (cols.profile >= 0 && profiles && !profiles.has((r[cols.profile] ?? '').trim())) continue;
    out.push({ title: r[cols.title] ?? '', series: cols.series >= 0 ? r[cols.series] ?? '' : undefined });
  }
  return out;
}

/** The profiles in a Prime Video file, with how many rows each has, in the order they first appear. */
export function primeProfiles(rows: string[][], col: number): { name: string; rows: number }[] {
  const seen = new Map<string, number>();
  for (const r of rows.slice(1)) {
    const p = (r[col] ?? '').trim();
    seen.set(p, (seen.get(p) ?? 0) + 1);
  }
  return [...seen].map(([name, n]) => ({ name, rows: n }));
}

// ---- the names in a title (AC-39 to AC-42) -------------------------------------------------------------------------

const MARKER_WORDS = new Set(['season', 'series', 'part', 'volume', 'chapter', 'collection', 'book', 'episode']);
const NUMBER_WORDS = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']);

/** A number as a season marker writes it: digits, a Roman numeral (to 39), or an English word to twenty. */
export function isNumberWord(s: string): boolean {
  if (/^\d{1,4}$/.test(s)) return true;
  if (NUMBER_WORDS.has(s)) return true;
  return s.length > 0 && s.length <= 8 && /^x{0,3}(ix|iv|v?i{0,3})$/.test(s);
}

/** Text with runs of spaces made one and the ends trimmed (for comparing a part). */
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The number a marker writes, as digits (for telling episodes apart across marker spellings). */
function numberOf(s: string): string {
  if (/^\d+$/.test(s)) return String(Number(s));
  const w = [...NUMBER_WORDS].indexOf(s);
  if (w >= 0) return String(w + 1);
  const val: Record<string, number> = { i: 1, v: 5, x: 10 };
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const a = val[s[i]];
    const b = val[s[i + 1]] ?? 0;
    n += a < b ? -a : a;
  }
  return String(n);
}

/**
 * A title's series and episode, or null: the series name is everything before the first season marker (AC-39). A
 * marker is a part between colons, after the first and before the last, that is a marker word and a number, `S` and
 * digits, `Limited Series`, or the series name so far followed by a number. A series name keeps its own colons
 * (AC-40). The episode is the marker's number and the rest of the title, so one episode written with two marker
 * spellings ("Season 1", "S1") is counted once.
 */
export function splitSeries(title: string): { name: string; episode: string } | null {
  const parts = title.split(':').map(squash);
  if (parts.length < 3 || !parts[0]) return null;
  // the canonical title, the parts joined by ': ', in lower case; the name so far is a prefix of it, read by position
  const canon = parts.join(': ').toLowerCase();
  let at = parts[0].length;
  for (let i = 1; i < parts.length - 1; i++) {
    const p = parts[i].toLowerCase();
    const nameLen = at;
    at += 2 + parts[i].length;
    if (!p) continue;
    let num: string | null = null;
    if (p === 'limited series') num = 'limited';
    else if (/^s\d{1,4}$/.test(p)) num = numberOf(p.slice(1));
    else {
      const sp = p.indexOf(' ');
      if (sp > 0 && MARKER_WORDS.has(p.slice(0, sp)) && isNumberWord(p.slice(sp + 1))) num = numberOf(p.slice(sp + 1));
      // "Name: Name 3: ...": the part is the name so far, a space and a number
      else if (p.length > nameLen + 1 && p.charCodeAt(nameLen) === 32 && p.slice(0, nameLen) === canon.slice(0, nameLen) && isNumberWord(p.slice(nameLen + 1))) num = numberOf(p.slice(nameLen + 1));
    }
    if (num !== null) return { name: parts.slice(0, i).join(': '), episode: `${num}|${canon.slice(at + 2)}` };
  }
  return null;
}

/** The series name in a title, or null (AC-39, AC-40; splitSeries). */
export const seriesName = (title: string): string | null => splitSeries(title)?.name ?? null;

/** A row that holds no title: empty, or only spaces and colons (AC-42). */
export const isBroken = (s: string): boolean => /^[\s:]*$/.test(s);

const keyOf = (s: string) => squash(s).toLowerCase();

/** What a file holds, before any search. */
export interface Analysis {
  /** The file's rows after the header (the profiles not picked left out). */
  rows: number;
  /** Rows with no title (AC-42). */
  broken: number;
  /** Series found by a season marker or a series column: the name, the rows, the distinct episodes and their titles. */
  marked: { name: string; rows: number; titles: Map<string, { title: string; rows: number }> }[];
  /** Rows with no marker, one per distinct title (case and spacing ignored). */
  plain: { title: string; rows: number }[];
}

/** Groups a file's rows into series and single titles (AC-39, AC-40, AC-42). Linear in the rows' length. */
export function analyze(entries: readonly Entry[]): Analysis {
  const marked = new Map<string, Analysis['marked'][number]>();
  const plain = new Map<string, { title: string; rows: number }>();
  let broken = 0;
  for (const e of entries) {
    const series = e.series && !isBroken(e.series) ? squash(e.series) : null;
    if (isBroken(e.title) && !series) {
      broken += 1;
      continue;
    }
    const title = squash(e.title);
    const split = series ? null : splitSeries(title);
    const name = series ?? split?.name;
    if (name) {
      const k = keyOf(name);
      const g = marked.get(k) ?? { name, rows: 0, titles: new Map() };
      marked.set(k, g);
      g.rows += 1;
      const tk = split ? split.episode : keyOf(title || name);
      const t = g.titles.get(tk) ?? { title: title || name, rows: 0 };
      g.titles.set(tk, t);
      t.rows += 1;
      continue;
    }
    const k = keyOf(title);
    const p = plain.get(k) ?? { title, rows: 0 };
    plain.set(k, p);
    p.rows += 1;
  }
  return { rows: entries.length, broken, marked: [...marked.values()], plain: [...plain.values()] };
}

// ---- matching (AC-41, AC-43) ---------------------------------------------------------------------------------------

export type ItemState = 'matched' | 'choose' | 'episode' | 'not_found' | 'skipped';

/** One line of the list the person checks: a series or a title, the rows it covers, and what the search found. */
export interface ImportItem {
  n: number;
  /** The name shown and searched, and the kind it is searched as. */
  name: string;
  kind: Media;
  rows: number;
  /** Distinct episodes, for a series (AC-47's "You watched N episodes"); null for a film. */
  episodes: number | null;
  state: ItemState;
  match: TitleItem | null;
  /** "Which one?": the results with the same name. */
  choices: TitleItem[];
  /** "An episode of <series>, or not?": the series the title may be an episode of. */
  series: TitleItem | null;
  /** Ticked to be marked as seen (AC-44: every item can be unticked). */
  tick: boolean;
}

/** The search the run asks: at most 20 names of one kind a call, at most 5 results each (AC-51). */
export type SearchFn = (kind: Media, names: string[]) => Promise<TitleItem[][]>;

const queryOf = (name: string) => Array.from(name).slice(0, MAX_QUERY_CHARS).join('').trim();
/** A name the function accepts once it drops NUL and lone surrogates (src/server/tmdb.ts cleanText); others are not sent. */
const searchable = (name: string): boolean => {
  for (const ch of queryOf(name)) {
    const c = ch.codePointAt(0)!;
    if (c !== 0 && !(c >= 0xd800 && c <= 0xdfff) && ch.trim()) return true;
  }
  return false;
};

/**
 * The search of an import, in rounds: first the names as the file gives them (series names of marked groups and of
 * rows that share the words before a colon as series; every other title as a film), then what the first answers
 * call for (a group that is not a series searched title by title as films; a single title that is no film, its first
 * part as a series). Answers are kept by kind and name, so a stopped search goes on where it stopped (screen 11).
 */
export class ImportRun {
  readonly analysis: Analysis;
  items: ImportItem[] = [];
  /** Answers kept, by kind and name. */
  private readonly answers = new Map<string, TitleItem[]>();
  /** Names searched and names to search, for "Finding titles: n of m". */
  done = 0;
  total = 0;

  constructor(analysis: Analysis) {
    this.analysis = analysis;
  }

  private key(kind: Media, name: string): string {
    return `${kind}|${normName(name) || name}`;
  }

  /** Searches every name not yet answered, 20 a call, calling `progress` after each call; throws when a call fails. */
  private async ask(search: SearchFn, wanted: [Media, string][], progress: () => void, live: () => boolean): Promise<boolean> {
    const todo = new Map<string, [Media, string]>();
    for (const [kind, name] of wanted) {
      const k = this.key(kind, name);
      if (this.answers.has(k) || todo.has(k)) continue;
      if (searchable(name)) todo.set(k, [kind, name]);
      else this.answers.set(k, []);
    }
    this.total = this.done + todo.size;
    progress();
    for (const kind of ['movie', 'tv'] as Media[]) {
      const names = [...todo.values()].filter(([k]) => k === kind).map(([, n]) => n);
      for (let i = 0; i < names.length; i += 20) {
        const chunk = names.slice(i, i + 20);
        const got = await search(kind, chunk.map(queryOf));
        if (!live()) return false;
        chunk.forEach((n, j) => this.answers.set(this.key(kind, n), got[j] ?? []));
        this.done += chunk.length;
        progress();
      }
    }
    return true;
  }

  private exact(kind: Media, name: string): TitleItem[] {
    return exactMatches(name, this.answers.get(this.key(kind, name)) ?? []).filter((t) => t.media === kind);
  }

  /** The words before the first colon of a title with no marker, or null. */
  private static prefix(title: string): string | null {
    const i = title.indexOf(':');
    if (i <= 0) return null;
    const p = squash(title.slice(0, i));
    return p && !isBroken(p) ? p : null;
  }

  /**
   * Runs the search and builds the list. `live` says whether the page still wants the answer (a change of person
   * stops it: no more searches). Resolves false when stopped; throws when a search call fails (the answers so far are
   * kept for "Try again").
   */
  async run(search: SearchFn, progress: () => void = () => undefined, live: () => boolean = () => true): Promise<boolean> {
    const a = this.analysis;
    // AC-41, rows with no marker that share the words before a colon (D-84): two different titles or more are searched
    // as one series first; one title on two rows or more (watched over two evenings, or again) is searched as a film
    // first, as a single row is, and becomes the series only when no film has its name
    const byPrefix = new Map<string, { prefix: string; titles: Analysis['plain'] }>();
    for (const p of a.plain) {
      const pre = ImportRun.prefix(p.title);
      if (!pre) continue;
      const k = keyOf(pre);
      const g = byPrefix.get(k) ?? { prefix: pre, titles: [] };
      byPrefix.set(k, g);
      g.titles.push(p);
    }
    const groups = [...byPrefix.values()].filter((g) => g.titles.length >= 2);
    const inGroup = new Set(groups.flatMap((g) => g.titles));
    const singles = a.plain.filter((p) => !inGroup.has(p));
    // round 1
    const first: [Media, string][] = [
      ...a.marked.map((g): [Media, string] => ['tv', g.name]),
      ...groups.map((g): [Media, string] => ['tv', g.prefix]),
      ...singles.map((p): [Media, string] => ['movie', p.title]),
    ];
    if (!(await this.ask(search, first, progress, live))) return false;
    // round 2: what the first answers call for
    const second: [Media, string][] = [];
    for (const g of a.marked) if (!this.exact('tv', g.name).length) for (const t of g.titles.values()) second.push(['movie', t.title]);
    for (const g of groups) if (!this.exact('tv', g.prefix).length) for (const t of g.titles) second.push(['movie', t.title]);
    for (const p of singles) {
      const pre = ImportRun.prefix(p.title);
      if (pre && !this.exact('movie', p.title).length) second.push(['tv', pre]);
    }
    if (!(await this.ask(search, second, progress, live))) return false;
    // the list
    const items: ImportItem[] = [];
    const add = (it: Omit<ImportItem, 'n' | 'tick' | 'match' | 'choices' | 'series' | 'state'>, found: TitleItem[], series: TitleItem | null = null) => {
      const state: ItemState = found.length === 1 ? 'matched' : found.length > 1 ? 'choose' : series ? 'episode' : 'not_found';
      items.push({ ...it, n: items.length, state, match: found.length === 1 ? found[0] : null, choices: found.length > 1 ? found : [], series, tick: true });
    };
    const films = (titles: Iterable<{ title: string; rows: number }>) => {
      for (const t of titles) add({ name: t.title, kind: 'movie', rows: t.rows, episodes: null }, this.exact('movie', t.title));
    };
    for (const g of a.marked) {
      const found = this.exact('tv', g.name);
      // a marked group whose name is not a series is searched as films by its full titles (AC-41)
      if (found.length) add({ name: g.name, kind: 'tv', rows: g.rows, episodes: g.titles.size }, found);
      else films(g.titles.values());
    }
    for (const g of groups) {
      const found = this.exact('tv', g.prefix);
      if (found.length) add({ name: g.prefix, kind: 'tv', rows: g.titles.reduce((s, t) => s + t.rows, 0), episodes: g.titles.length }, found);
      else films(g.titles);
    }
    for (const p of singles) {
      const found = this.exact('movie', p.title);
      const pre = ImportRun.prefix(p.title);
      const asSeries = !found.length && pre ? this.exact('tv', pre) : [];
      // one title on two rows or more that no film has the name of, whose first part is a series: that series (AC-41's
      // "two rows or more ... become a series"), with one episode
      if (p.rows >= 2 && asSeries.length) add({ name: pre!, kind: 'tv', rows: p.rows, episodes: 1 }, asSeries);
      // a single row that is no film, whose first part is a series, is asked: "An episode of <series>, or not?"
      else add({ name: p.title, kind: 'movie', rows: p.rows, episodes: null }, found, asSeries.length === 1 ? asSeries[0] : null);
    }
    this.items = items;
    return true;
  }
}

/** The summary's numbers (AC-42): they add up to the file's rows. */
export function summary(a: Analysis, items: readonly ImportItem[]): { films: number; series: number; check: number; notFound: number; skipped: number; total: number; ticked: number } {
  const s = { films: 0, series: 0, check: 0, notFound: 0, skipped: a.broken, total: a.rows, ticked: 0 };
  const ticked = new Set<string>();
  for (const it of items) {
    if (it.state === 'matched' && it.match) {
      if (it.match.media === 'tv') s.series += it.rows;
      else s.films += it.rows;
      if (it.tick) ticked.add(`${it.match.media}:${it.match.id}`);
    } else if (it.state === 'choose' || it.state === 'episode') s.check += it.rows;
    else if (it.state === 'not_found') s.notFound += it.rows;
    else s.skipped += it.rows;
  }
  // the titles "Mark as seen" would mark: what AC-48's "fewer than 50" counts on the review (Manager's note, m3)
  s.ticked = ticked.size;
  return s;
}

/** The batch items to save: one per title ticked, a title matched twice joined (its episodes added), in batches of 100. */
export function toSave(items: readonly ImportItem[], source: ImportSource): { media: Media; id: number; source: ImportSource; episodes: number | null; title: TitleItem }[][] {
  const byKey = new Map<string, { media: Media; id: number; source: ImportSource; episodes: number | null; title: TitleItem }>();
  for (const it of items) {
    if (it.state !== 'matched' || !it.match || !it.tick) continue;
    const m = it.match;
    const k = `${m.media}:${m.id}`;
    const episodes = m.media === 'tv' ? it.episodes ?? 1 : null;
    const was = byKey.get(k);
    if (was) was.episodes = was.episodes === null || episodes === null ? was.episodes ?? episodes : Math.min(100000, was.episodes + episodes);
    else byKey.set(k, { media: m.media, id: m.id, source, episodes: episodes === null ? null : Math.min(100000, episodes), title: m });
  }
  const all = [...byKey.values()];
  const out: (typeof all)[] = [];
  for (let i = 0; i < all.length; i += 100) out.push(all.slice(i, i + 100));
  return out;
}
