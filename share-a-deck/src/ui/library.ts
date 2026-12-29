/**
 * "My decks" (`#/mine`, AC-60) and "My data" (`#/data`, AC-70). Every text from a deck goes in as text (AC-74), its
 * direction controls already taken out by the repository (TR-sad-1). Each list or answer is read again after an
 * action, so what is drawn is what the database holds.
 */
import { cardCount, copyTitle, HIDDEN_WORDS, MESSAGES, REFUSAL_WORDS, shownTitle, SOURCE_WORDS } from '../core/messages';
import { DeckRefusal, type DeckRepository, type SavedDeck } from '../lib/repository';
import { ask } from './dialog';
import { button, el, type Screen } from './dom';
import { refusalNode, sharePanel, type ClipboardLike, type Outcome, type Saver } from './saving';

export interface LibraryDeps {
  doc: Document;
  go: (hash: string) => void;
  /** The signed-in person's decks, or null when nobody is signed in. */
  repo: DeckRepository | null;
  saver: Saver;
  /** Moves the focus to the sign-in buttons of the top bar. */
  signIn: () => void;
  /** "24 Dec 2026, 10:05" in the person's own zone. */
  when?: (iso: string) => string;
  clipboard?: ClipboardLike | null;
}

export const localWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

/** The signed-out state of a screen that needs a person: the sentence, a button to the sign-in, and the adults line. */
function signedOut(text: string, signIn: () => void): HTMLElement[] {
  return [el('p', { class: 'notice' }, text), el('div', { class: 'actions' }, button(MESSAGES.signIn, signIn, { class: 'primary' })), el('p', { class: 'muted small' }, MESSAGES.adultsOnly)];
}

export function libraryScreen(deps: LibraryDeps): Screen {
  const when = deps.when ?? localWhen;
  const body = el('div', { class: 'library-body' });
  const said = el('div', { class: 'library-status', role: 'status' });
  const node = el('section', { class: 'library' }, el('h1', { tabindex: '-1' }, MESSAGES.mineHeading), said, body);
  // AC-63: before a deck is shared, the page says what anyone with the link will see.
  if (deps.repo) node.append(el('p', { class: 'muted small share-what' }, MESSAGES.shareWhat), el('p', { class: 'link-row' }, el('a', { href: '#/data' }, MESSAGES.myData)));
  let live = true;
  const repo = deps.repo;

  const sayOutcome = (o: Outcome | null) => {
    if (!o || o.kind === 'stale' || o.kind === 'cancelled') return;
    if (o.kind === 'refused') said.replaceChildren(refusalNode(o.refusal));
    else if (o.kind === 'failed') said.replaceChildren(el('p', {}, REFUSAL_WORDS.failed));
  };

  function row(d: SavedDeck): HTMLElement {
    const title = shownTitle(d.title);
    const state = d.status === 'hidden' ? MESSAGES.hiddenState : d.shareCode ? MESSAGES.sharedState : MESSAGES.notSharedState;
    const shareArea = el('div', { class: 'share-area' });
    const actions = el('div', { class: 'actions deck-actions' });
    const named = (label: string) => `${label}: ${title}`;
    actions.append(
      button(MESSAGES.play, () => deps.go(`#/mine/${d.id}/phone`), { 'aria-label': named(MESSAGES.play) }),
      button(MESSAGES.edit, () => deps.go(`#/edit/${d.id}`), { 'aria-label': named(MESSAGES.edit) }),
    );
    // R5a.1-4: one action of a row at a time, its question included, so a double press runs it once.
    let busy = false;
    const once = (fn: () => Promise<void>) => () => {
      if (busy) return;
      busy = true;
      void fn().finally(() => (busy = false));
    };
    /** After a list read again, the focus goes to the heading (or to the new share link), never to the page's body. */
    const heading = () => node.querySelector<HTMLElement>('h1')?.focus();
    const dup = button(
      MESSAGES.duplicate,
      once(async () => {
        if (!repo) return;
        const copy = copyTitle(d.title);
        const o = await deps.saver.save({ title: copy, topic: d.topic, cards: d.cards, source: 'copied' }, null, { host: node, opener: dup });
        if (!live) return;
        if (o.kind !== 'saved') return sayOutcome(o);
        await load();
        said.replaceChildren(el('p', {}, MESSAGES.duplicated(shownTitle(copy))));
        heading();
      }),
      { 'aria-label': named(MESSAGES.duplicate) },
    );
    actions.append(dup);
    const stopped = async (o: Outcome | null) => {
      if (!live) return;
      if (o) return sayOutcome(o);
      await load();
      said.replaceChildren(el('p', {}, MESSAGES.stopped));
      heading();
    };
    // A hidden deck cannot be shared; its owner may share a duplicate, which gets a new link (AC-60, AC-67).
    if (d.status !== 'hidden') {
      if (d.shareCode) {
        const stop = button(
          MESSAGES.stopSharing,
          once(async () => {
            const yes = await ask({ host: node, opener: stop, title: MESSAGES.stopSharing, body: [el('p', {}, MESSAGES.stopSharingAsk)], confirm: MESSAGES.stopSharing, safe: true });
            if (yes) await stopped(await deps.saver.unshare(d.id));
          }),
          { 'aria-label': named(MESSAGES.stopSharing) },
        );
        actions.append(stop);
      } else {
        const share = button(
          MESSAGES.share,
          once(async () => {
            const o = await deps.saver.share(null, d.id, { host: node, opener: share });
            if (!live) return;
            if (o.kind !== 'shared') return sayOutcome(o);
            await load();
            const again = body.querySelector<HTMLElement>(`[data-id="${d.id}"] .share-area`);
            again?.replaceChildren(sharePanel({ code: o.code, host: node, clipboard: deps.clipboard, stop: () => deps.saver.unshare(d.id), onStopped: (x) => void stopped(x) }));
            (again?.querySelector<HTMLElement>('.share-link') ?? node.querySelector<HTMLElement>('h1'))?.focus();
          }),
          { 'aria-label': named(MESSAGES.share) },
        );
        actions.append(share);
      }
    }
    const del = button(
      MESSAGES.deleteDeck,
      once(async () => {
        const yes = await ask({ host: node, opener: del, title: MESSAGES.deleteDeck, body: [el('p', { dir: 'auto' }, MESSAGES.deleteAsk(title))], confirm: MESSAGES.deleteDeck, safe: true });
        if (!yes || !repo) return;
        try {
          await repo.remove(d.id);
        } catch (e) {
          if (!live) return;
          if (e instanceof DeckRefusal) {
            // RTT-3, R6.F4-2: the database deleted nothing because the deck is not in this person's decks (deleted in
            // another tab, or never theirs): the list is read again, so what is drawn is what it holds, and the page
            // says why, as Share and Stop sharing say it.
            await load();
            if (!live) return;
            said.replaceChildren(refusalNode(e));
            heading();
          } else said.replaceChildren(el('p', {}, REFUSAL_WORDS.failed));
          return;
        }
        if (!live) return;
        await load();
        said.replaceChildren(el('p', { dir: 'auto' }, MESSAGES.deletedDeck(title)));
        heading();
      }),
      { 'aria-label': named(MESSAGES.deleteDeck) },
    );
    actions.append(del);
    return el(
      'li',
      { class: 'saved-deck', 'data-id': d.id },
      el('h2', { class: 'deck-title' }, el('a', { href: `#/mine/${d.id}`, dir: 'auto' }, title)),
      el('p', { class: 'deck-meta' }, `${cardCount(d.cards.length)} · ${SOURCE_WORDS[d.source]} · ${state}`),
      d.hiddenReason ? el('p', { class: 'hidden-reason' }, HIDDEN_WORDS[d.hiddenReason]) : null,
      // AC-69: plays are counted only from the link, so a deck that was never shared shows none.
      d.shareCode || d.plays > 0 ? el('p', { class: 'plays muted small' }, `${MESSAGES.playedTimes(d.plays)} ${MESSAGES.playedNote}`) : null,
      el('p', { class: 'muted small' }, MESSAGES.lastChanged(when(d.updatedAt))),
      actions,
      shareArea,
    );
  }

  async function load(): Promise<void> {
    if (!repo) return;
    let decks: SavedDeck[];
    try {
      decks = await repo.list();
    } catch {
      if (!live) return;
      body.replaceChildren(el('p', { role: 'alert' }, MESSAGES.mineFailed), el('div', { class: 'actions' }, button(MESSAGES.tryAgain, () => void first())));
      return;
    }
    if (!live) return;
    if (decks.length === 0) {
      body.replaceChildren(el('p', {}, MESSAGES.mineEmpty), el('div', { class: 'actions' }, el('a', { href: '#/make', class: 'button primary' }, MESSAGES.makeDeck)));
      return;
    }
    body.replaceChildren(el('ul', { class: 'saved-decks', 'aria-label': MESSAGES.mineHeading }, ...decks.map(row)));
  }

  function first(): Promise<void> {
    said.replaceChildren();
    body.replaceChildren(el('p', { role: 'status' }, MESSAGES.mineLoading));
    return load();
  }

  if (!repo) body.replaceChildren(...signedOut(MESSAGES.mineSignedOut, deps.signIn));
  else void first();
  return { node, dispose: () => void (live = false) };
}

export interface DataDeps {
  doc: Document;
  repo: DeckRepository | null;
  signIn: () => void;
  /** Saves a file (a download in the browser). */
  download: (name: string, text: string) => void;
  /** The sign-in panel's "Delete my account", or null where there is none (a build without the database). */
  accountControl: (() => HTMLElement | null) | null;
  /** A sentence to show first: the farewell after "Delete my account" (R5a.1-5). */
  note?: string | null;
}

export const EXPORT_FILE = 'share-a-deck-decks.json';

export function dataScreen(deps: DataDeps): Screen {
  const said = el('div', { class: 'data-status', role: 'status' });
  const node = el('section', { class: 'my-data' }, el('h1', { tabindex: '-1' }, MESSAGES.dataHeading));
  let live = true;
  const repo = deps.repo;
  if (deps.note) node.append(el('p', { class: 'notice', role: 'status' }, deps.note));
  if (!repo) {
    node.append(...signedOut(MESSAGES.dataSignedOut, deps.signIn));
    return { node, dispose: () => undefined };
  }
  // AC-78: a failure says so in words, with "Try again", which repeats what failed.
  const fail = (again: () => void) => live && said.replaceChildren(el('p', { role: 'alert' }, MESSAGES.dataFailed), el('div', { class: 'actions' }, button(MESSAGES.tryAgain, again)));
  const runDownload = () => {
    said.replaceChildren(el('p', {}, MESSAGES.dataLoading));
    void repo.exportData().then((data) => {
      if (!live) return;
      deps.download(EXPORT_FILE, JSON.stringify(data, null, 2));
      const none = Array.isArray(data.decks) && data.decks.length === 0;
      said.replaceChildren(el('p', {}, MESSAGES.downloaded), ...(none ? [el('p', {}, MESSAGES.dataEmpty)] : []));
    }, () => fail(runDownload));
  };
  const download = button(MESSAGES.downloadDecks, runDownload, { class: 'primary' });
  const typed = el('input', { type: 'text', id: 'delete-all-word', autocomplete: 'off', spellcheck: 'false' });
  const deleteAll = button(MESSAGES.deleteAll, () => {
    typed.value = '';
    void ask({
      host: node,
      opener: deleteAll,
      title: MESSAGES.deleteAll,
      body: [el('p', {}, MESSAGES.deleteAllAsk), el('label', { for: typed.id }, MESSAGES.typeDelete), typed],
      confirm: MESSAGES.deleteAll,
      check: () => (typed.value.trim() === 'DELETE' ? null : MESSAGES.typeDeleteFirst),
      first: () => typed,
    }).then(async (yes) => {
      if (!yes) return;
      try {
        const n = await repo.deleteAll();
        if (live) said.replaceChildren(el('p', {}, MESSAGES.deletedCount(n)), el('p', { class: 'link-row' }, el('a', { href: '#/mine' }, MESSAGES.myDecks)));
      } catch {
        // "Try again" asks again: deleting every deck is never done without the typed DELETE.
        fail(() => deleteAll.click());
      }
    });
  });
  const account = deps.accountControl?.() ?? null;
  node.append(el('p', {}, MESSAGES.dataHelp), el('div', { class: 'actions' }, download, deleteAll), said);
  if (account) node.append(el('div', { class: 'account-delete' }, account));
  return { node, dispose: () => void (live = false) };
}
