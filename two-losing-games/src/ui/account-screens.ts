/**
 * The two account screens of milestone 4: "My data" (`#/data`, AC-33) and the admin's list (`#/admin`, AC-34,
 * AC-35). Each reads through the AccountApi only for a signed-in person, says what it is doing ("Loading your
 * data...", "Loading..."), says a failure plainly with "Try again", and drops any answer that arrives after the person
 * changed or the screen was drawn again, so nothing of one person is shown to the next (AC-30).
 */
import { ADMIN_LIMIT, type AccountApi, type AdminRow, type MyData } from '../lib/patterns-api';
import { SIGNED_OUT_PATTERNS_AT_SIGN_IN } from './about';
import { el } from './dom';

export interface Person {
  id: string;
  email: string | null;
}

export const DATA_FILE = 'two-losing-games-my-data.json';
export const DELETE_DATA_LINE = 'This removes your saved patterns and your first and last visit dates. Your HintWise account stays.';
export const DATA_LOADING = 'Loading your data...';
export const DATA_LOAD_FAILED = 'Your data could not be loaded.';
export const DOWNLOAD_FAILED = 'The download failed. Try again.';
export const DELETE_FAILED = 'Nothing was deleted. Try again.';
export const NO_PATTERNS = 'You have no saved patterns.';
export const ADMINS_ONLY = 'This page is for HintWise admins';
export const NOBODY = 'Nobody has signed in yet.';
export const ADMIN_FAILED = 'The list could not be loaded.';

const patternsWord = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'pattern' : 'patterns'}`;

/** A stored time as plain text, "2026-12-27 10:05 UTC"; nothing for none. */
export function formatWhen(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Saves `text` as a file (AC-33): a Blob behind a temporary link. Throws when the browser cannot. */
export function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  try {
    const a = el('a', { href: url, download: name, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** The file's contents: the app, when it was made, the patterns with their dates, and the first and last visit. */
export function dataFile(data: MyData, now: Date = new Date()): string {
  return `${JSON.stringify({ app: 'two-losing-games', exported_at: now.toISOString(), patterns: data.patterns, first_seen: data.first_seen, last_seen: data.last_seen }, null, 2)}\n`;
}

export interface Screen {
  root: HTMLElement;
  heading: HTMLElement;
  /** Draws the screen for the person now, and reads what it needs. */
  show(): void;
  /** Empties the screen and drops any answer on its way, so nothing of the last person stays in the page (R6.1-4). */
  clear(): void;
}

export interface DataScreenOptions {
  person(): Person | null;
  /** The account's calls, once sign-in is there. */
  api(): AccountApi | null;
  /** How many patterns this device keeps for a signed-out player. */
  deviceCount(): number;
  /** True while the page waits for sign-in to say who is there (a load that may be someone's): nothing is counted. */
  pending?: () => boolean;
  /** Clears the device's patterns (the page clears its list too). */
  clearDevice(): void;
  /** After "Delete my data in this app": the page empties its list. */
  onDeleted(): void;
  /** The platform's "Delete my account" control, once sign-in is there, for `personId`, the person drawn; `onDone` gets its farewell. */
  deleteAccount?: (onDone: (message: string) => void, personId: string) => HTMLElement | null;
  save?: (name: string, text: string) => void;
}

/** A line with a "Try again" button that calls `again`. */
function withRetry(text: string, again: () => void): HTMLElement[] {
  const b = el('button', { type: 'button', class: 'secondary try-again' }, 'Try again');
  b.addEventListener('click', again);
  return [el('span', {}, text, ' '), b];
}

export function createDataScreen(o: DataScreenOptions): Screen {
  const heading = el('h2', { id: 'data-heading', tabindex: -1 }, 'My data');
  const body = el('div', { class: 'data-body' });
  const root = el('section', { class: 'data', 'aria-labelledby': 'data-heading', hidden: true }, heading, body, el('p', {}, el('a', { href: '#/' }, 'Back to the game')));
  const save = o.save ?? saveFile;
  /** Each drawing's number: an answer for an older one is dropped. */
  let drawn = 0;
  let farewell = '';
  /**
   * The answer of a delete that came back after the screen was drawn again: said by the next drawing for the person
   * who deleted, and by no one else (R4.2-1). Any other drawing drops it.
   */
  let carried: { text: string; id: string } | null = null;

  const signedIn = (person: Person, api: AccountApi) => {
    const mine = drawn;
    const live = () => mine === drawn && o.person()?.id === person.id;
    const summary = el('p', { class: 'data-summary', role: 'status' });
    const status = el('p', { class: 'data-status', role: 'status' }, carried && carried.id === person.id ? carried.text : '');
    carried = null;
    const read = (then: (d: MyData) => void, failed: () => void) => {
      summary.replaceChildren(DATA_LOADING);
      api.myData(person.id).then(
        (d) => {
          if (!live()) return;
          summary.replaceChildren(
            d.patterns.length === 0 ? NO_PATTERNS : `You have ${patternsWord(d.patterns.length)} saved.`,
            ...(d.first_seen ? [` First used signed in: ${formatWhen(d.first_seen)}. Last: ${formatWhen(d.last_seen)}.`] : []),
          );
          then(d);
        },
        () => {
          if (!live()) return;
          summary.replaceChildren(...withRetry(DATA_LOAD_FAILED, failed));
        },
      );
    };
    const look = () => read(() => undefined, look);
    const download = el('button', { type: 'button', class: 'primary' }, 'Download my data');
    const doDownload = () => {
      status.replaceChildren();
      read((d) => {
        try {
          save(DATA_FILE, dataFile(d));
          status.replaceChildren(`Saved ${DATA_FILE}.`);
        } catch {
          status.replaceChildren(...withRetry(DOWNLOAD_FAILED, doDownload));
        }
      }, doDownload);
    };
    download.addEventListener('click', doDownload);

    const del = el('button', { type: 'button', class: 'secondary' }, 'Delete my data in this app');
    const confirmRow = el('div', { class: 'confirm', hidden: true });
    const yes = el('button', { type: 'button', class: 'primary' }, 'Yes, delete');
    const no = el('button', { type: 'button', class: 'secondary' }, 'Cancel');
    confirmRow.append(el('p', {}, 'Delete your saved patterns and your visit dates in this app? This cannot be undone.'), yes, no);
    del.addEventListener('click', () => {
      confirmRow.hidden = false;
      yes.focus();
    });
    no.addEventListener('click', () => {
      confirmRow.hidden = true;
      del.focus();
    });
    const doDelete = () => {
      confirmRow.hidden = true;
      yes.disabled = true;
      status.replaceChildren('Deleting...');
      api.deleteMyData(person.id).then(
        (n) => {
          yes.disabled = false;
          // The page's list, the goals and the device follow the delete whenever it answers, for the same person
          // (R4.1-5); only the screen's own lines need the drawing they were made in.
          if (o.person()?.id !== person.id) return;
          o.onDeleted();
          const done = `Deleted ${patternsWord(n)}. Your list is empty.`;
          if (mine === drawn && !root.hidden) {
            status.replaceChildren(done);
            summary.replaceChildren(NO_PATTERNS);
          } else {
            // Drawn again meanwhile, or hidden (each visit draws it anew): the next drawing says it.
            carried = { text: done, id: person.id };
            if (!root.hidden) draw();
          }
        },
        () => {
          yes.disabled = false;
          if (!live()) return;
          status.replaceChildren(...withRetry(DELETE_FAILED, doDelete));
        },
      );
    };
    yes.addEventListener('click', doDelete);

    body.replaceChildren(
      el('p', {}, `Signed in as ${person.email ?? 'you'}. Your patterns are kept in your HintWise account.`),
      summary,
      el('div', { class: 'data-actions' }, download),
      el('h3', {}, 'Delete'),
      el('p', { class: 'delete-line' }, DELETE_DATA_LINE),
      el('div', { class: 'data-actions' }, del),
      confirmRow,
      status,
      // Its farewell is shown on the signed-out screen; the sign-out may have drawn that screen already.
      ...[
        o.deleteAccount?.((message) => {
          farewell = message;
          if (!o.person() && !root.hidden) draw();
        }, person.id) ?? null,
      ].filter((x): x is HTMLElement => x !== null),
    );
    look();
  };

  const signedOut = () => {
    const status = el('p', { class: 'data-status', role: 'status' }, farewell);
    farewell = '';
    carried = null;
    const n = o.deviceCount();
    // With sign-in, what signing in does to them (R4.1-2); a build without it keeps them in the browser only.
    const parts: Node[] = [el('p', { class: 'data-signed-out' }, 'You are not signed in. The patterns you try are kept in this browser only.', ...(o.api() ? [` ${SIGNED_OUT_PATTERNS_AT_SIGN_IN}`] : []))];
    if (n === 0) {
      parts.push(el('p', { class: 'data-summary' }, NO_PATTERNS));
    } else {
      const clear = el('button', { type: 'button', class: 'secondary' }, 'Clear the patterns on this device');
      const confirmRow = el('div', { class: 'confirm', hidden: true });
      const yes = el('button', { type: 'button', class: 'primary' }, 'Yes, clear');
      const no = el('button', { type: 'button', class: 'secondary' }, 'Cancel');
      confirmRow.append(el('p', {}, `Clear ${patternsWord(n)} from this device? This cannot be undone.`), yes, no);
      clear.addEventListener('click', () => {
        confirmRow.hidden = false;
        yes.focus();
      });
      no.addEventListener('click', () => {
        confirmRow.hidden = true;
        clear.focus();
      });
      yes.addEventListener('click', () => {
        o.clearDevice();
        draw();
        const s = body.querySelector('.data-status') as HTMLElement;
        s.textContent = `Cleared ${patternsWord(n)} from this device.`;
        heading.focus({ preventScroll: true });
      });
      parts.push(el('p', { class: 'data-summary' }, `${patternsWord(n)} ${n === 1 ? 'is' : 'are'} saved on this device.`), el('div', { class: 'data-actions' }, clear), confirmRow);
    }
    body.replaceChildren(...parts, status);
  };

  const draw = () => {
    drawn++;
    const person = o.person();
    const api = o.api();
    if (person && api) signedIn(person, api);
    else if (o.pending?.()) body.replaceChildren(el('p', { class: 'data-summary', role: 'status' }, DATA_LOADING));
    else signedOut();
  };

  return {
    root,
    heading,
    show: draw,
    clear: () => {
      drawn++;
      body.replaceChildren();
    },
  };
}

export interface AdminScreenOptions {
  person(): Person | null;
  api(): AccountApi | null;
}

/** Newest first by first seen, nobody's first seen last, at most 2,000 (the function's order, kept by the page too). */
export function adminOrder(rows: readonly AdminRow[]): AdminRow[] {
  const t = (r: AdminRow) => (r.first_seen ? Date.parse(r.first_seen) : Number.NEGATIVE_INFINITY);
  return [...rows].sort((a, b) => t(b) - t(a)).slice(0, ADMIN_LIMIT);
}

export function createAdminScreen(o: AdminScreenOptions): Screen {
  const heading = el('h2', { id: 'admin-heading', tabindex: -1 }, 'People who signed in');
  // A short status line is announced; the table, up to 2,000 rows, sits outside it (R4.1-9).
  const line = el('p', { class: 'admin-line', role: 'status' });
  const box = el('div', { class: 'admin-box' });
  const body = el('div', { class: 'admin-body' }, line, box);
  const say = (...nodes: (Node | string)[]) => {
    line.replaceChildren(...nodes);
    box.replaceChildren();
  };
  const root = el('section', { class: 'admin', 'aria-labelledby': 'admin-heading', hidden: true }, heading, body, el('p', {}, el('a', { href: '#/' }, 'Back to the game')));
  let drawn = 0;

  const table = (rows: AdminRow[]) => {
    const head = ['Email', 'Name', 'First seen', 'Last seen', 'Saved patterns'];
    return el(
      'div',
      { class: 'table-wrap admin-wrap', role: 'region', 'aria-label': 'People who signed in', tabindex: 0 },
      el(
        'table',
        { class: 'admin-table' },
        el('caption', {}, `${rows.length.toLocaleString('en-US')} ${rows.length === 1 ? 'person' : 'people'}, newest first`),
        el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
        // Every value goes in as text (textContent), never as markup.
        el('tbody', {}, ...rows.map((r) => el('tr', {}, el('td', {}, r.email ?? '-'), el('td', {}, r.name ?? '-'), el('td', {}, formatWhen(r.first_seen)), el('td', {}, formatWhen(r.last_seen)), el('td', {}, String(r.patterns))))),
      ),
    );
  };

  const draw = () => {
    const mine = ++drawn;
    const person = o.person();
    const api = o.api();
    if (!person || !api) {
      // Signed out: no admin function is called.
      say(ADMINS_ONLY);
      return;
    }
    const live = () => mine === drawn && o.person()?.id === person.id;
    say('Loading...');
    const failed = () => {
      if (live()) say(...withRetry(ADMIN_FAILED, draw));
    };
    api.isAdmin(person.id).then((admin) => {
      if (!live()) return;
      if (!admin) {
        say(ADMINS_ONLY);
        return;
      }
      api.adminUsers(person.id).then((rows) => {
        if (!live()) return;
        if (rows.length === 0) {
          say(NOBODY);
          return;
        }
        const shown = adminOrder(rows);
        say(`${shown.length.toLocaleString('en-US')} ${shown.length === 1 ? 'person has' : 'people have'} signed in.`);
        box.replaceChildren(table(shown));
      }, failed);
    }, failed);
  };

  return {
    root,
    heading,
    show: draw,
    clear: () => {
      drawn++;
      // The status line and the table's box stay (the line is a live region); only what they hold goes.
      line.replaceChildren();
      box.replaceChildren();
    },
  };
}
