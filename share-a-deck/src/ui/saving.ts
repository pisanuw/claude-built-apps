/**
 * Saving and sharing a deck for the signed-in person (AC-58, AC-59, AC-62): the adult confirmation once per person,
 * the save (a new deck, or an owner's edit), the share, and every answer as an outcome the screen words. A change of
 * person while a call is under way makes its outcome `stale`: the screen that asked has been drawn again for the new
 * person, and the answer is dropped (AC-62).
 */
import { CATEGORY_WORDS, type Flag } from '../core/kidsafe';
import { MESSAGES, REFUSAL_WORDS } from '../core/messages';
import type { Track } from '../lib/analytics';
import { DeckRefusal, type DeckInput, type DeckRepository, type SavedDeck } from '../lib/repository';
import { ask } from './dialog';
import { button, el } from './dom';

/** The app's address: a share link is always this, whatever page made it (AC-63). */
export const APP_ORIGIN = 'https://share-a-deck.hintwise.org';
export const shareLink = (code: string) => `${APP_ORIGIN}/#/d/${code}`;

export type Outcome =
  | { kind: 'signIn' }
  | { kind: 'cancelled' }
  | { kind: 'saved'; deck: SavedDeck; created: boolean }
  | { kind: 'shared'; deck: SavedDeck; code: string }
  /** `deck`: the deck was saved before the step that was refused or lost (a Share of a new deck, R5a.1-1). */
  | { kind: 'refused'; refusal: DeckRefusal; deck?: SavedDeck }
  | { kind: 'failed'; deck?: SavedDeck }
  | { kind: 'stale' };

export interface SaverDeps {
  /** The signed-in person's id, or null. */
  person: () => string | null;
  /** That person's decks, or null in a build without the database. */
  repo: () => DeckRepository | null;
  track: Track;
}

/** Where a question is drawn and which control asked it. */
export interface Asker {
  host: HTMLElement;
  opener?: HTMLElement | null;
}

export interface Saver {
  /** True once the person has confirmed they are an adult; asks in a dialog the first time (AC-58). */
  adult(at: Asker): Promise<boolean | 'stale'>;
  /** Saves `d` as a new deck (`id` null) or over the person's deck `id`. */
  save(d: DeckInput, id: string | null, at: Asker): Promise<Outcome>;
  /** Saves `d` first when given, then shares the deck. */
  share(d: DeckInput | null, id: string | null, at: Asker): Promise<Outcome>;
  /** Stops sharing the person's deck `id`. */
  unshare(id: string): Promise<Outcome | null>;
}

/** The dialog's body: the checkbox, which must be ticked to confirm. */
function adultBox(): { body: HTMLElement; box: HTMLInputElement } {
  const box = el('input', { type: 'checkbox', id: 'adult-box' });
  return { body: el('p', { class: 'check-row' }, box, el('label', { for: 'adult-box' }, MESSAGES.adultCheck)), box };
}

export function makeSaver(deps: SaverDeps): Saver {
  /** People who have confirmed in this page, so the dialog never comes again and confirm_adult is called once. */
  const confirmed = new Set<string>();

  async function adult(at: Asker): Promise<boolean | 'stale'> {
    const who = deps.person();
    const repo = deps.repo();
    if (!who || !repo) return false;
    if (confirmed.has(who)) return true;
    let known = false;
    try {
      known = await repo.adultConfirmed();
    } catch {
      known = false;
    }
    if (deps.person() !== who) return 'stale';
    if (known) {
      confirmed.add(who);
      return true;
    }
    const { body, box } = adultBox();
    const yes = await ask({ host: at.host, opener: at.opener, title: MESSAGES.adultAsk, body: [body, el('p', { class: 'muted small' }, MESSAGES.adultsOnly)], confirm: MESSAGES.adultConfirm, check: () => (box.checked ? null : MESSAGES.adultTick) });
    if (!yes) return false;
    if (deps.person() !== who) return 'stale';
    await repo.confirmAdult();
    if (deps.person() !== who) return 'stale';
    confirmed.add(who);
    return true;
  }

  /** Runs `fn` for the person signed in now; its answer is dropped if the person changes meanwhile. */
  async function asPerson(at: Asker, fn: (repo: DeckRepository) => Promise<Outcome>): Promise<Outcome> {
    const who = deps.person();
    const repo = deps.repo();
    if (!who) return { kind: 'signIn' };
    if (!repo) return { kind: 'failed' };
    try {
      const ok = await adult(at);
      if (ok === 'stale') return { kind: 'stale' };
      if (!ok) return { kind: 'cancelled' };
      const out = await fn(repo);
      return deps.person() === who ? out : { kind: 'stale' };
    } catch (e) {
      if (deps.person() !== who) return { kind: 'stale' };
      return e instanceof DeckRefusal ? { kind: 'refused', refusal: e } : { kind: 'failed' };
    }
  }

  const write = async (repo: DeckRepository, d: DeckInput, id: string | null) => {
    const deck = id ? await repo.update(id, d) : await repo.create(d);
    if (!id) deps.track('deck_saved');
    return deck;
  };

  return {
    adult,
    save: (d, id, at) => asPerson(at, async (repo) => ({ kind: 'saved', deck: await write(repo, d, id), created: !id })),
    share: (d, id, at) =>
      asPerson(at, async (repo) => {
        // AC-87: a public action asks first, in a dialog that says what anyone with the link will see (AC-63). Nothing
        // is saved or shared on Cancel or Escape.
        const yes = await ask({ host: at.host, opener: at.opener, title: MESSAGES.shareAsk, body: [el('p', {}, MESSAGES.shareWhat), el('p', {}, MESSAGES.shareCopies)], confirm: MESSAGES.shareConfirm });
        if (!yes) return { kind: 'cancelled' };
        const deck = d ? await write(repo, d, id) : await repo.get(id ?? '');
        if (!deck) throw new DeckRefusal('no_such_deck');
        // R5a.1-1: from here the deck is saved, whatever the share answers; the outcome says so, so a second press
        // updates this deck instead of saving another.
        try {
          const code = await repo.share(deck.id);
          deps.track('deck_shared');
          return { kind: 'shared', deck: { ...deck, shareCode: code }, code };
        } catch (e) {
          return e instanceof DeckRefusal ? { kind: 'refused', refusal: e, deck } : { kind: 'failed', deck };
        }
      }),
    async unshare(id) {
      const who = deps.person();
      const repo = deps.repo();
      if (!who || !repo) return { kind: 'signIn' };
      try {
        await repo.unshare(id);
        return deps.person() === who ? null : { kind: 'stale' };
      } catch (e) {
        return e instanceof DeckRefusal ? { kind: 'refused', refusal: e } : { kind: 'failed' };
      }
    },
  };
}

/** One failing field as the page names it: "Title: <text>", "Card 9: <text>", and how to change it. */
export interface FieldRef {
  label: string;
  text: string;
  change?: () => void;
}

/**
 * A refusal in words (AC-59, AC-63): its sentence, and for `not_kid_safe` and `bad_card` each failing field by name and
 * text with its category, and a "Change" button where the screen can take the person to it. `deck_limit` is the
 * database's own sentence, as it is.
 */
export function refusalNode(r: DeckRefusal, field: (f: Flag) => FieldRef = (f) => ({ label: f.field, text: '' })): HTMLElement {
  const sentence = r.code === 'deck_limit' ? r.message : REFUSAL_WORDS[r.code];
  const node = el('div', { class: 'refusal' }, el('p', {}, sentence));
  if ((r.code === 'not_kid_safe' || r.code === 'bad_card') && r.fields.length) {
    const byField = new Map<string, Flag[]>();
    for (const f of r.fields) byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
    const list = el('ul', { class: 'refused-fields' });
    for (const flags of byField.values()) {
      const ref = field(flags[0]);
      const words = flags.map((f) => CATEGORY_WORDS[f.category] ?? f.category).join(', ');
      const line = el('span', { dir: 'auto' }, ref.text ? `${ref.label}: ${ref.text}` : ref.label);
      list.append(el('li', {}, line, ` (${words})`, ref.change ? button(MESSAGES.edit, ref.change, { class: 'link-button', 'aria-label': `${MESSAGES.edit} ${ref.label}` }) : null));
    }
    node.append(list);
  }
  return node;
}

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/**
 * A shared deck's link with "Copy link" (the clipboard, or the link selected for copying by hand) and "Stop sharing",
 * which asks first and then says that the old link no longer works (AC-63's panel; milestone 5b adds the step before
 * sharing).
 */
export function sharePanel(opts: { code: string; host: HTMLElement; clipboard?: ClipboardLike | null; stop: () => Promise<Outcome | null>; onStopped: (outcome: Outcome | null) => void }): HTMLElement {
  const link = shareLink(opts.code);
  const box = el('input', { type: 'text', readonly: true, class: 'share-link', 'aria-label': MESSAGES.shareLinkLabel });
  box.value = link;
  const said = el('p', { class: 'share-status', role: 'status' });
  const copy = button(MESSAGES.copyLink, () => {
    const byHand = () => {
      box.focus();
      box.select();
      said.textContent = MESSAGES.copyByHand;
    };
    if (!opts.clipboard) return byHand();
    opts.clipboard.writeText(link).then(() => (said.textContent = MESSAGES.copied), byHand);
  });
  const stop = button(MESSAGES.stopSharing, () => {
    void ask({ host: opts.host, opener: stop, title: MESSAGES.stopSharing, body: [el('p', {}, MESSAGES.stopSharingAsk)], confirm: MESSAGES.stopSharing, safe: true }).then(async (yes) => {
      if (yes) opts.onStopped(await opts.stop());
    });
  });
  return el('div', { class: 'share-panel' }, el('p', {}, MESSAGES.sharedNow), box, el('div', { class: 'actions' }, copy, stop), said);
}
