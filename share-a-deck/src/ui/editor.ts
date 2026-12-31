/**
 * The editor (`#/edit/new`; AC-47, AC-48, AC-57): the unsaved deck's title, topic note and cards, each checked as it is
 * typed and marked "Not kid-safe" with its category in words; add, edit in place, remove, "Undo" for the last 10
 * removals, "Remove not kid-safe cards"; "Play" opens `#/draft/phone`. Every change is kept in the tab's draft. After
 * "Remove" the focus moves to the next card's text (S3-4). Save and Share are drawn only when the page has them
 * (milestone 5); their blocking is the model's (`blockersOf`).
 */
import { countLine, DeckEditor, EDIT_MESSAGES, blockersOf, markLine, marksOf } from '../core/editor';
import { checkText, type Flag, type FlagCategory } from '../core/kidsafe';
import { HIDDEN_WORDS, MESSAGES, REFUSAL_WORDS } from '../core/messages';
import { saveDeckOf, type Draft } from '../core/deck';
import type { DraftStore } from '../lib/draft-store';
import type { SavedDeck } from '../lib/repository';
import { button, el, ignoreHeldKey, scrubInput, type Screen } from './dom';
import { refusalNode, sharePanel, type Asker, type ClipboardLike, type FieldRef, type Outcome } from './saving';

/**
 * Save and Share (milestone 5); the editor draws them only when given. Each is handed the deck without its marked
 * cards (AC-47) and where to ask (the adult dialog of AC-58), and answers an outcome the editor words.
 */
export interface DeckActions {
  save(d: Draft, at: Asker): Promise<Outcome> | void;
  share(d: Draft, at: Asker): Promise<Outcome> | void;
  /** Stops sharing the saved deck being edited. */
  unshare?(): Promise<Outcome | null>;
  /** The editor did not press the resumed Save or Share (it is blocked): the pending action is over. */
  resumeDone?(): void;
}

export interface EditorDeps {
  doc: Document;
  go: (hash: string) => void;
  drafts: DraftStore;
  /** A note to show once at the top (what the paste left out, what the maker wrote). */
  note?: string | null;
  actions?: DeckActions;
  /** The saved deck being edited (`#/edit/<id>`), whose draft is in page memory; none for the tab's unsaved deck. */
  saved?: SavedDeck | null;
  /** Press Save or Share as soon as the editor is drawn: the action asked for before signing in (AC-61). */
  resume?: 'save' | 'share' | null;
  clipboard?: ClipboardLike | null;
  /** A sentence with a link, shown at the top: a copy asked for before signing in that was not made (R5b.1-1, D-135). */
  notice?: { text: string; href: string; label: string } | null;
  /** An outcome to show at once: a Share of a new deck that saved it and was then refused or lost (R5a.1-1). */
  firstOutcome?: Outcome | null;
}

/** The deck as it would be saved, as one string, to tell a saved deck's editor from its unsaved changes. */
const deckKey = (d: Draft) => {
  const s = saveDeckOf(d);
  return JSON.stringify([s.title, s.topic, s.cards.map((c) => [c.t, c.h ?? '']), s.source]);
};

let screens = 0;

export function editorScreen(deps: EditorDeps): Screen {
  const prefix = `ed${++screens}`;
  const ed = new DeckEditor(deps.drafts.get() ?? { title: '', topic: '', cards: [], source: 'typed' });
  const keep = () => deps.drafts.set(ed.draft);
  keep();

  const announcer = el('p', { class: 'announcer visually-hidden', role: 'status', 'aria-live': 'polite' });
  const say = (text: string) => announcer.replaceChildren(el('span', {}, text));

  /** A labelled text field with its mark and its message below it. */
  function field(id: string, label: string, value: string, maxlength: number) {
    const input = el('input', { id, type: 'text', value, maxlength: String(maxlength), dir: 'auto', autocomplete: 'off', 'aria-describedby': `${id}-mark ${id}-msg` });
    input.value = value;
    const mark = el('p', { id: `${id}-mark`, class: 'mark', hidden: true });
    const msg = el('p', { id: `${id}-msg`, class: 'field-error', hidden: true });
    return { wrap: el('div', { class: 'field' }, el('label', { for: id }, label), input, mark, msg), input, mark, msg };
  }
  const showMark = (mark: HTMLElement, cats: readonly FlagCategory[], owner?: HTMLElement) => {
    mark.textContent = cats.length ? markLine(cats) : '';
    mark.hidden = cats.length === 0;
    owner?.classList.toggle('marked', cats.length > 0);
  };
  const showMsg = (msg: HTMLElement, input: HTMLInputElement, text: string | null) => {
    msg.textContent = text ?? '';
    msg.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  const title = field(`${prefix}-title`, MESSAGES.deckTitleLabel, ed.draft.title, 200);
  const topic = field(`${prefix}-topic`, MESSAGES.topicNoteLabel, ed.draft.topic, 400);
  const bind = (f: ReturnType<typeof field>, set: (v: string) => string | null, get: () => string) => {
    f.input.addEventListener('input', () => {
      showMsg(f.msg, f.input, set(f.input.value));
      showMark(f.mark, checkText(f.input.value), f.wrap);
      keep();
      update();
    });
    f.input.addEventListener('change', () => {
      if (f.input.getAttribute('aria-invalid')) f.input.value = get();
    });
    showMark(f.mark, checkText(get()), f.wrap);
  };
  bind(title, (v) => ed.setTitle(v), () => ed.draft.title);
  bind(topic, (v) => ed.setTopic(v), () => ed.draft.topic);

  const count = el('p', { class: 'card-count' });
  const removeMarked = button(MESSAGES.removeMarked, () => {
    const n = ed.removeMarked();
    keep();
    drawCards();
    say(MESSAGES.removed(n));
    undo.focus();
  });
  const undo = button(MESSAGES.undo, () => {
    if (undo.getAttribute('aria-disabled')) return;
    const r = ed.undo();
    if (!r) {
      showMsg(addMsg, addText, ed.undoable ? EDIT_MESSAGES.deckFull : null);
      return;
    }
    keep();
    drawCards();
    const words = [r.at.length ? MESSAGES.restored(r.at.length) : '', r.skipped ? EDIT_MESSAGES.notBack(r.skipped) : ''].filter(Boolean).join(' ');
    say(words);
    undoNote.textContent = r.skipped ? EDIT_MESSAGES.notBack(r.skipped) : '';
    (r.at.length ? list.querySelectorAll<HTMLInputElement>('.card-text')[r.at[0]] : undo)?.focus();
  });
  const undoNote = el('p', { class: 'undo-note notice' });
  const list = el('ol', { class: 'card-list', 'aria-label': MESSAGES.cardsHeading });

  function row(i: number): HTMLElement {
    const card = ed.draft.cards[i];
    const n = i + 1;
    const id = `${prefix}-c${i}`;
    const text = el('input', { type: 'text', class: 'card-text', maxlength: '100', dir: 'auto', autocomplete: 'off', 'aria-label': MESSAGES.cardLabel(n), 'aria-describedby': `${id}-mark ${id}-msg` });
    text.value = card.t;
    const clue = el('input', { type: 'text', class: 'card-clue', maxlength: '150', dir: 'auto', autocomplete: 'off', placeholder: 'Clue (optional)', 'aria-label': MESSAGES.clueLabel(n), 'aria-describedby': `${id}-cmark ${id}-msg` });
    clue.value = card.h ?? '';
    const mark = el('p', { id: `${id}-mark`, class: 'mark', hidden: true });
    const cmark = el('p', { id: `${id}-cmark`, class: 'mark', hidden: true });
    const msg = el('p', { id: `${id}-msg`, class: 'field-error', hidden: true });
    const remove = button(MESSAGES.removeCard, () => removeAt(i), { class: 'remove', 'aria-label': MESSAGES.removeCardName(n) });
    const li = el('li', { class: 'card-row' }, el('div', { class: 'card-inputs' }, text, clue, remove), mark, cmark, msg);
    showMark(mark, checkText(card.t), li);
    showMark(cmark, card.h ? checkText(card.h) : []);
    text.addEventListener('input', () => {
      showMsg(msg, text, ed.editCard(i, text.value));
      showMark(mark, checkText(text.value), li);
      keep();
      update();
    });
    clue.addEventListener('input', () => {
      showMsg(msg, clue, ed.editClue(i, clue.value));
      showMark(cmark, checkText(clue.value));
      keep();
      update();
    });
    // A refused edit leaves the card as it was; the message stays to say why.
    text.addEventListener('change', () => {
      if (text.getAttribute('aria-invalid')) text.value = ed.draft.cards[i]?.t ?? text.value;
    });
    clue.addEventListener('change', () => {
      if (clue.getAttribute('aria-invalid')) clue.value = ed.draft.cards[i]?.h ?? '';
    });
    return li;
  }

  function removeAt(i: number): void {
    const was = ed.draft.cards[i]?.t;
    ed.remove(i);
    keep();
    drawCards();
    if (was !== undefined) say(`Removed ${was}.`);
    // S3-4: the focus goes to the next card's text, or the one before at the end, or the new card's box.
    const texts = list.querySelectorAll<HTMLInputElement>('.card-text');
    (texts[i] ?? texts[i - 1] ?? addText).focus();
  }

  function drawCards(): void {
    list.replaceChildren(...ed.draft.cards.map((_, i) => row(i)));
    update();
  }

  const addText = el('input', { id: `${prefix}-new`, type: 'text', maxlength: '100', dir: 'auto', autocomplete: 'off', 'aria-describedby': `${prefix}-new-mark` });
  const addClue = el('input', { id: `${prefix}-newclue`, type: 'text', maxlength: '150', dir: 'auto', autocomplete: 'off', 'aria-describedby': `${prefix}-newclue-mark` });
  // The new card and its clue are checked as they are typed too (AC-47; R4.1-10).
  const addMark = el('p', { id: `${prefix}-new-mark`, class: 'mark', hidden: true });
  const addClueMark = el('p', { id: `${prefix}-newclue-mark`, class: 'mark', hidden: true });
  addText.addEventListener('input', () => showMark(addMark, checkText(addText.value)));
  addClue.addEventListener('input', () => showMark(addClueMark, checkText(addClue.value)));
  const addMsg = el('p', { class: 'field-error', hidden: true, role: 'alert' });
  const add = () => {
    const err = ed.add(addText.value, addClue.value);
    showMsg(addMsg, addText, err);
    if (err) {
      addText.focus();
      return;
    }
    const t = ed.draft.cards[ed.draft.cards.length - 1].t;
    addText.value = '';
    addClue.value = '';
    showMark(addMark, []);
    showMark(addClueMark, []);
    keep();
    drawCards();
    say(`Added ${t}.`);
    addText.focus();
  };
  const addButton = button(MESSAGES.addCard, add, { class: 'add-card' });
  for (const box of [addText, addClue]) {
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        add();
      }
    });
  }

  // AC-48 on both editors (R5a.1-2): the unsaved deck plays from the tab's draft, a saved deck from its own routes,
  // which read the saved version, so its Play waits until its changes are saved.
  const saved = deps.saved ?? null;
  const hidden = saved?.status === 'hidden';
  const playHash = saved ? `#/mine/${saved.id}/phone` : '#/draft/phone';
  const moreHash = saved ? `#/mine/${saved.id}` : '#/draft';
  let baseline = saved ? deckKey({ title: saved.title, topic: saved.topic, cards: saved.cards, source: saved.source }) : '';
  const unsaved = () => !!saved && deckKey(ed.draft) !== baseline;
  const play = button(MESSAGES.play, () => {
    if (!play.getAttribute('aria-disabled')) deps.go(playHash);
  }, { class: 'primary' });
  const more = button(MESSAGES.moreWays, () => {
    if (!more.getAttribute('aria-disabled')) deps.go(moreHash);
  });
  const outcome = el('div', { class: 'save-outcome' });
  /** A Save or Share pressed signed out: its sentence under the heading as well (D-176). */
  const signInTop = el('div', { class: 'signin-needed' });
  const shareArea = el('div', { class: 'share-area' });
  let busy = false;
  /** Runs Save or Share and words its outcome (AC-58, AC-59, AC-61). */
  const act = (which: 'save' | 'share', b: HTMLButtonElement) => {
    if (b.getAttribute('aria-disabled') || busy) return;
    const snapshot = ed.draft;
    const deck = saveDeckOf(snapshot);
    const answer = deps.actions![which](deck, { host: node, opener: b });
    if (!answer) return;
    busy = true;
    outcome.replaceChildren(el('p', { role: 'status' }, MESSAGES.saving));
    void answer.then((o) => {
      busy = false;
      show(o, snapshot, false, which);
    });
  };
  const save = deps.actions ? button(MESSAGES.save, () => act('save', save!)) : null;
  // A hidden deck cannot be shared (AC-67's rule, as on My decks); its owner may share a duplicate (R5a.1-3).
  const share = deps.actions && !hidden ? button(MESSAGES.share, () => act('share', share!)) : null;

  /** The failing field a refusal names, as the editor shows it: the database counts only the cards it was handed. */
  const fieldOf = (snapshot: Draft) => {
    const kept = snapshot.cards.map((c, i) => (checkText(c.t).length ? -1 : i)).filter((i) => i >= 0);
    return (f: Flag): FieldRef => {
      if (f.field === 'Title') return { label: MESSAGES.deckTitleLabel, text: snapshot.title, change: () => title.input.focus() };
      if (f.field === 'Topic note') return { label: 'Topic note', text: snapshot.topic, change: () => topic.input.focus() };
      const m = /^Card (\d+)('s clue)?$/.exec(f.field);
      const i = m ? kept[Number(m[1]) - 1] : undefined;
      if (i === undefined) return { label: f.field, text: '' };
      const card = snapshot.cards[i];
      const box = () => list.querySelectorAll<HTMLInputElement>(m![2] ? '.card-clue' : '.card-text')[i];
      return m![2] ? { label: MESSAGES.clueLabel(i + 1), text: card.h ?? '', change: () => box()?.focus() } : { label: MESSAGES.cardLabel(i + 1), text: card.t, change: () => box()?.focus() };
    };
  };

  /** `first`: the outcome a new deck's editor is opened with, whose save the editor's note has already told. */
  function show(o: Outcome, snapshot: Draft, first = false, which: 'save' | 'share' = 'save'): void {
    if (o.kind === 'stale') return;
    signInTop.replaceChildren();
    if (o.kind === 'cancelled') return void outcome.replaceChildren();
    if (o.kind === 'signIn') {
      const words = which === 'share' ? MESSAGES.signInToShare : MESSAGES.signInToSave;
      // The live check's observation (D-176): the focus goes to the sign-in buttons at the top of the page, so the
      // sentence is shown under the heading too, where the person now is; the one by the buttons is the live region.
      signInTop.replaceChildren(el('p', { class: 'notice' }, words));
      return void outcome.replaceChildren(el('p', { class: 'notice', role: 'status' }, words), el('p', { class: 'muted small' }, MESSAGES.adultsOnly));
    }
    // R5a.2-2: a saved deck's Share updates the deck before it shares it, so once the deck came back the changes are
    // saved, whatever the share answered: Play plays them, and a refusal says they are saved.
    const keptChanges = !!saved && (o.kind === 'shared' || ((o.kind === 'refused' || o.kind === 'failed') && !!o.deck));
    if (keptChanges) {
      baseline = deckKey(snapshot);
      update();
    }
    const savedLine: Node[] = keptChanges && !first ? [el('p', { role: 'status' }, MESSAGES.savedChanges)] : [];
    if (o.kind === 'failed') return void outcome.replaceChildren(...savedLine, el('p', { role: 'alert' }, REFUSAL_WORDS.failed));
    if (o.kind === 'refused') {
      const n = refusalNode(o.refusal, fieldOf(snapshot));
      n.setAttribute('role', 'alert');
      return void outcome.replaceChildren(...savedLine, n);
    }
    if (o.kind === 'saved') {
      if (saved && !o.created) {
        baseline = deckKey(snapshot);
        update();
      }
      return void outcome.replaceChildren(el('p', { role: 'status' }, o.created ? MESSAGES.saved : MESSAGES.savedChanges));
    }
    outcome.replaceChildren();
    drawShare(o.code);
  }

  function drawShare(code: string | null): void {
    if (hidden && saved?.hiddenReason) {
      changesNote.hidden = true;
      // Manager's note on 5a: the sentence names Duplicate, which is on My decks; the link takes the owner there.
      return void shareArea.replaceChildren(el('p', { class: 'hidden-reason' }, HIDDEN_WORDS[saved.hiddenReason]), el('p', {}, REFUSAL_WORDS.deck_hidden), el('p', { class: 'link-row' }, el('a', { href: '#/mine' }, MESSAGES.backToMine)));
    }
    shareWhat.hidden = !!code;
    if (!code || !deps.actions) return void shareArea.replaceChildren();
    shareArea.replaceChildren(
      sharePanel({
        code,
        host: node,
        clipboard: deps.clipboard,
        stop: () => deps.actions!.unshare?.() ?? Promise.resolve(null),
        onStopped: (o) => {
          if (o) return show(o, ed.draft);
          shareArea.replaceChildren(el('p', { role: 'status' }, MESSAGES.stopped));
          changesNote.hidden = true;
          shareWhat.hidden = false;
        },
      }),
    );
    changesNote.hidden = false;
  }
  // AC-59: an edit of a shared deck shows on its link at once, and the editor says so.
  const changesNote = el('p', { class: 'muted changes-note', hidden: !deps.saved?.shareCode || hidden }, MESSAGES.changesShow);
  // AC-63: before the deck is shared, the Share step says what anyone with the link will see.
  const shareWhat = el('p', { id: `${prefix}-sharewhat`, class: 'muted small share-what' }, MESSAGES.shareWhat);
  const playWhy = el('p', { id: `${prefix}-playwhy`, class: 'blocked muted' });
  const saveWhy = el('p', { id: `${prefix}-savewhy`, class: 'blocked muted' });
  play.setAttribute('aria-describedby', playWhy.id);
  more.setAttribute('aria-describedby', playWhy.id);
  save?.setAttribute('aria-describedby', saveWhy.id);
  share?.setAttribute('aria-describedby', `${saveWhy.id} ${shareWhat.id}`);

  const setBlocked = (b: HTMLButtonElement | null, blocked: boolean) => {
    if (!b) return;
    if (blocked) b.setAttribute('aria-disabled', 'true');
    else b.removeAttribute('aria-disabled');
  };

  function update(): void {
    // The Undo note describes the last Undo only: any later edit takes it away (R4.2-2, D-101); Undo sets it after this.
    undoNote.textContent = '';
    const marks = marksOf(ed.draft);
    const marked = marks.cards.filter((m) => m.t.length).length;
    count.textContent = ed.draft.cards.length ? countLine(ed.draft.cards.length, marked) : MESSAGES.editorEmpty;
    removeMarked.hidden = marked === 0;
    setBlocked(undo, ed.undoable === 0);
    const b = blockersOf(ed.draft, marks);
    const playBlocks = unsaved() ? [...b.play, MESSAGES.saveToPlay] : b.play;
    setBlocked(play, playBlocks.length > 0);
    setBlocked(more, playBlocks.length > 0);
    playWhy.textContent = playBlocks.join(' ');
    playWhy.hidden = playBlocks.length === 0;
    setBlocked(save, b.save.length > 0);
    setBlocked(share, b.share.length > 0);
    const saveOnly = b.save.filter((r) => !b.play.includes(r));
    saveWhy.textContent = deps.actions ? saveOnly.join(' ') : '';
    saveWhy.hidden = !deps.actions || saveOnly.length === 0;
  }

  const node = el(
    'section',
    { class: 'editor' },
    el('h1', { tabindex: '-1' }, MESSAGES.editTitle),
    signInTop,
    deps.note ? el('p', { class: 'notice', role: 'status' }, deps.note) : null,
    deps.notice ? el('p', { class: 'notice copy-notice', role: 'status' }, `${deps.notice.text} `, el('a', { href: deps.notice.href }, deps.notice.label)) : null,
    deps.drafts.memoryOnly && !deps.saved ? el('p', { class: 'notice' }, MESSAGES.onlyInPage) : null,
    title.wrap,
    topic.wrap,
    el('h2', {}, MESSAGES.cardsHeading),
    count,
    el('div', { class: 'actions editor-tools' }, removeMarked, undo),
    el('p', { class: 'muted small' }, MESSAGES.undoHelp),
    undoNote,
    list,
    el(
      'div',
      { class: 'add-row' },
      el('label', { for: addText.id }, MESSAGES.newCardLabel),
      addText,
      addMark,
      el('label', { for: addClue.id }, MESSAGES.newClueLabel),
      addClue,
      addClueMark,
      addButton,
      addMsg,
    ),
    el('div', { class: 'actions editor-actions' }, play, more, save, share),
    playWhy,
    saveWhy,
    deps.actions ? changesNote : null,
    share ? shareWhat : null,
    outcome,
    shareArea,
    el('p', { class: 'link-row' }, el('a', { href: '#/make' }, MESSAGES.makeDeck)),
    announcer,
  );
  node.addEventListener('keydown', ignoreHeldKey, true);
  // Every box of the editor, the card rows' too (they are drawn again on each change), in the capture phase: before the
  // box's own listener reads it.
  node.addEventListener('input', scrubInput, true);
  drawCards();
  drawShare(deps.saved?.shareCode ?? null);
  if (deps.firstOutcome) show(deps.firstOutcome, ed.draft, true);
  return {
    node,
    mounted() {
      const b = deps.resume === 'share' ? share : deps.resume === 'save' ? save : null;
      if (!b) return;
      if (b.getAttribute('aria-disabled')) deps.actions?.resumeDone?.();
      else b.click();
    },
    dispose: () => undefined,
  };
}
