/**
 * "Make a deck" (`#/make`; AC-46, AC-51 to AC-56): a deck from a topic, through HintWise's gateway for a signed-in
 * person or with the person's own key for anyone; the own key's panel; and the box for a typed or pasted list. Each
 * leads to the editor with the deck in the tab's draft. Nothing is requested until a person who is signed in, or has
 * saved a key, opens the page or presses "Make a deck".
 */
import { droppedNotes, parseList, PASTE_MAX_CHARS } from '../core/parse';
import { MESSAGES } from '../core/messages';
import { AGE_BANDS, AGE_WORDS, COUNTS, KIND_WORDS, KINDS, LANGUAGES, TOPIC_MAX, type MakeOptions } from '../core/prompt';
import type { DraftStore } from '../lib/draft-store';
import { getByokKey, setByokKey, type Allowance } from '../lib/llm';
import type { Track } from '../lib/analytics';
import { allowanceLine, capSentence, isAppOff, makeDeck, type MakeMode, type MakerCalls, type Offer, type Timers } from '../lib/maker';
import { button, el, ignoreHeldKey, scrubInput, type Screen } from './dom';
import { ask } from './dialog';
import { fieldId, select } from './setup';

export interface MakeDeps extends Timers {
  doc: Document;
  go: (hash: string) => void;
  drafts: DraftStore;
  calls: MakerCalls;
  /** Where the person's own key is kept (localStorage); null when there is none. */
  keys: Storage;
  /** Is somebody signed in now, and a way to hear of a change. */
  signedIn: () => boolean;
  onPersonChange: (fn: () => void) => () => void;
  /** Moves the focus to the sign-in buttons of the top bar. */
  signIn: () => void;
  /** Leaves a note for the editor's next draw. */
  note: (text: string | null) => void;
  now?: () => Date;
  /** The app events (AC-75): `deck_made` with the way it was made. */
  track?: Track;
}

type Gate = { kind: 'none' } | { kind: 'checking' } | { kind: 'open'; line: string | null } | { kind: 'off' } | { kind: 'capped'; sentence: string } | { kind: 'unknown' };

export function makeScreen(deps: MakeDeps): Screen {
  const now = deps.now ?? (() => new Date());
  const opts: MakeOptions = { topic: '', language: 'English', age: 'any', kind: 'words', count: 30 };
  let gate: Gate = { kind: 'none' };
  let checkCtl: AbortController | null = null;
  let makeCtl: AbortController | null = null;
  let keyOpen = false;

  const mode = (): MakeMode | null => (getByokKey(deps.keys) ? 'byok' : deps.signedIn() ? 'gateway' : null);

  // --- From a topic -------------------------------------------------------------------------------------------
  const topicId = fieldId('topic');
  const topicInput = el('input', { id: topicId, type: 'text', maxlength: String(TOPIC_MAX), autocomplete: 'off', dir: 'auto', 'aria-describedby': `${topicId}-hint` });
  topicInput.addEventListener('input', () => (opts.topic = topicInput.value));
  const fields = el(
    'div',
    { class: 'maker-fields' },
    el('div', { class: 'field stack' }, el('label', { for: topicId }, MESSAGES.topicLabel), topicInput),
    el('p', { id: `${topicId}-hint`, class: 'muted small' }, MESSAGES.topicHint),
    select(MESSAGES.languageLabel, opts.language, LANGUAGES, (v) => v, (v) => (opts.language = v), 'language'),
    select(MESSAGES.ageLabel, opts.age, AGE_BANDS, (v) => AGE_WORDS[v], (v) => (opts.age = v), 'age'),
    select(MESSAGES.kindLabel, opts.kind, KINDS, (v) => KIND_WORDS[v], (v) => (opts.kind = v), 'kind'),
    select(MESSAGES.countLabel, opts.count, COUNTS, (v) => String(v), (v) => (opts.count = v), 'count'),
  );
  const how = el('div', { class: 'maker-how' });
  const makeButton = button(MESSAGES.makeDeck, () => void start(), { class: 'primary make-button' });
  const progress = el('div', { class: 'maker-progress', hidden: true });
  const status = el('p', { class: 'maker-status', role: 'status' });
  const result = el('div', { class: 'maker-result', role: 'alert' });

  function offerButtons(offers: readonly Offer[]): HTMLElement | null {
    if (offers.length === 0) return null;
    const b = offers.map((o) => {
      if (o === 'tryAgain') return button(MESSAGES.tryAgain, () => void start());
      if (o === 'ownKey') return button(MESSAGES.useOwnKey, openKey);
      if (o === 'signIn') return button(MESSAGES.signIn, deps.signIn);
      return button(MESSAGES.typeInstead, () => pasteBox.focus());
    });
    return el('div', { class: 'actions' }, ...b);
  }

  function drawHow(): void {
    const m = mode();
    makeButton.hidden = m === null || (m === 'gateway' && (gate.kind === 'off' || gate.kind === 'capped'));
    if (m === 'byok') how.replaceChildren(el('p', {}, MESSAGES.makingWithKey));
    // M5a-D3: where the page asks to sign in, it says the sign-in is for adults (AC-58, D-106).
    else if (m === null) how.replaceChildren(el('p', { class: 'notice' }, MESSAGES.signInOrKey), offerButtons(['signIn', 'ownKey'])!, el('p', { class: 'muted small adults-line' }, MESSAGES.adultsOnly));
    else if (gate.kind === 'off') how.replaceChildren(el('p', { class: 'notice' }, MESSAGES.notSwitchedOn), offerButtons(['ownKey', 'typeList'])!);
    else if (gate.kind === 'capped') how.replaceChildren(el('p', { class: 'notice' }, gate.sentence), offerButtons(['ownKey', 'typeList'])!);
    else if (gate.kind === 'open' && gate.line) how.replaceChildren(el('p', { class: 'allowance' }, gate.line), offerButtons(['ownKey'])!);
    else how.replaceChildren(offerButtons(['ownKey'])!);
  }

  /** The gateway's check mode, for a signed-in person with no key of their own (AC-51). */
  async function check(): Promise<void> {
    checkCtl?.abort();
    checkCtl = null;
    if (mode() !== 'gateway') {
      gate = { kind: 'none' };
      drawHow();
      return;
    }
    const ctl = new AbortController();
    checkCtl = ctl;
    gate = { kind: 'checking' };
    drawHow();
    try {
      const a: Allowance = await deps.calls.check(ctl.signal);
      if (ctl.signal.aborted) return;
      gate = !a.allowed && a.scope ? { kind: 'capped', sentence: capSentence(a.scope, a.resets_at, now()) } : { kind: 'open', line: allowanceLine(a, now()) };
    } catch (err) {
      if (ctl.signal.aborted) return;
      gate = isAppOff(err) ? { kind: 'off' } : { kind: 'unknown' };
    }
    if (checkCtl === ctl) checkCtl = null;
    // The topic area now says it: the make's result would say it a second time (Manager's observation 1 on M4).
    const doc = deps.doc;
    const hadFocus = result.contains(doc.activeElement);
    if (gate.kind === 'off' || gate.kind === 'capped') result.replaceChildren();
    drawHow();
    if (hadFocus && !result.contains(doc.activeElement)) (how.querySelector<HTMLElement>('button') ?? topicInput).focus();
  }

  async function start(): Promise<void> {
    if (makeCtl) return;
    const m = mode();
    if (!m) return;
    const ctl = new AbortController();
    makeCtl = ctl;
    result.replaceChildren();
    makeButton.setAttribute('aria-disabled', 'true');
    progress.hidden = false;
    status.textContent = MESSAGES.making;
    cancel.focus();
    // makeDeck keeps the form as it was pressed (R4.1-2, D-92): the fields stay live while it waits.
    const r = await makeDeck(opts, m, deps.calls, deps, ctl.signal, now);
    if (makeCtl !== ctl) return;
    makeCtl = null;
    progress.hidden = true;
    status.textContent = '';
    makeButton.removeAttribute('aria-disabled');
    if (r.kind === 'deck') {
      deps.track?.('deck_made', { source: m });
      deps.drafts.set({ title: r.title, topic: '', cards: r.cards, source: 'generated' });
      deps.note(MESSAGES.madeFrom(r.cards.length));
      deps.go('#/edit/new');
      return;
    }
    result.replaceChildren(el('p', { class: 'notice' }, r.sentence), offerButtons(r.offers) ?? '');
    // A cap or the app switched off, seen at the make: the allowance line is out of date.
    if (m === 'gateway' && r.offers.includes('ownKey') && !r.offers.includes('tryAgain')) void check();
    if (r.sentence === MESSAGES.topicNotKidSafe || r.sentence === MESSAGES.topicEmpty || r.sentence === MESSAGES.topicLink) topicInput.focus();
    else (result.querySelector('button') ?? makeButton).focus();
  }
  const cancel = button(MESSAGES.cancel, () => {
    makeCtl?.abort();
    makeCtl = null;
    progress.hidden = true;
    status.textContent = '';
    makeButton.removeAttribute('aria-disabled');
    result.replaceChildren(el('p', { class: 'notice' }, MESSAGES.cancelled));
    makeButton.focus();
  });
  progress.append(cancel);

  // --- Your own key ---------------------------------------------------------------------------------------------
  const keySection = el('section', { class: 'own-key', 'aria-labelledby': 'own-key-h' });
  const keyId = fieldId('key');
  /** "Forget your key?" is on show; the screen is still drawn. */
  let asking = false;
  let live = true;
  function openKey(): void {
    keyOpen = true;
    drawKey();
    (keySection.querySelector<HTMLElement>('input') ?? keySection.querySelector<HTMLElement>('button'))?.focus();
  }
  function drawKey(): void {
    const saved = getByokKey(deps.keys);
    keySection.hidden = !saved && !keyOpen;
    const head = el('h2', { id: 'own-key-h' }, MESSAGES.ownKeyTitle);
    if (saved) {
      // Observation 4 of m6's acceptance: Anthropic shows a key only once, so forgetting it asks first (AC-87's dialog).
      const forget: HTMLButtonElement = button(MESSAGES.forgetKey, () => void forgetKey(), { 'aria-haspopup': 'dialog' });
      const forgetKey = async () => {
        if (asking) return;
        asking = true;
        const yes = await ask({ host: node, opener: forget, title: MESSAGES.forgetKeyAsk, body: [el('p', {}, MESSAGES.forgetKeyWhat)], confirm: MESSAGES.forgetKey, safe: true });
        asking = false;
        if (!yes || !live || !getByokKey(deps.keys)) return;
        setByokKey(null, deps.keys);
        // The panel stays open, with its confirmation and an empty key box to take the focus (R4.1-5).
        keyOpen = true;
        keyMsg.textContent = MESSAGES.keyForgotten;
        drawKey();
        drawHow();
        void check();
        (keySection.querySelector<HTMLElement>('input') ?? makeButton).focus();
      };
      keySection.replaceChildren(head, el('p', { class: 'key-saved' }, MESSAGES.keySaved(saved.slice(-4))), el('div', { class: 'actions key-actions' }, forget, el('p', { class: 'muted small key-belongs' }, MESSAGES.keyBelongs)), keyMsg);
      return;
    }
    const input = el('input', { id: keyId, type: 'password', autocomplete: 'off', spellcheck: 'false' });
    const saveKey = button(MESSAGES.saveKey, () => {
      if (!input.value.trim()) {
        keyMsg.textContent = MESSAGES.keyEmpty;
        input.focus();
        return;
      }
      setByokKey(input.value, deps.keys);
      input.value = '';
      keyMsg.textContent = '';
      checkCtl?.abort();
      gate = { kind: 'none' };
      drawKey();
      drawHow();
      makeButton.focus();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        saveKey.click();
      }
    });
    keySection.replaceChildren(head, el('p', { class: 'muted' }, MESSAGES.ownKeyHelp), el('div', { class: 'field' }, el('label', { for: keyId }, MESSAGES.keyLabel), input), el('div', { class: 'actions' }, saveKey), el('p', { class: 'muted small' }, MESSAGES.keyBelongs), keyMsg);
  }
  const keyMsg = el('p', { class: 'key-msg', role: 'status' });

  // --- Type or paste a list ---------------------------------------------------------------------------------------
  const pasteId = fieldId('paste');
  const pasteBox = el('textarea', { id: pasteId, rows: '8', maxlength: String(PASTE_MAX_CHARS), dir: 'auto' });
  const pasteMsg = el('p', { class: 'field-error', role: 'alert' });
  const useList = button(MESSAGES.useList, () => {
    const p = parseList(pasteBox.value);
    const notes = droppedNotes(p.dropped);
    if (p.cards.length === 0) {
      pasteMsg.textContent = notes.length ? `${MESSAGES.pasteEmpty} ${MESSAGES.leftOut(notes.join(', '))}` : MESSAGES.pasteEmpty;
      pasteBox.focus();
      return;
    }
    deps.drafts.set({ title: '', topic: '', cards: p.cards, source: 'pasted' });
    deps.note(notes.length ? MESSAGES.leftOut(notes.join(', ')) : null);
    deps.go('#/edit/new');
  }, { class: 'primary' });
  const startEmpty = button(MESSAGES.startEmpty, () => {
    deps.drafts.set({ title: '', topic: '', cards: [], source: 'typed' });
    deps.note(null);
    deps.go('#/edit/new');
  });

  const existing = deps.drafts.get();
  const node = el(
    'section',
    { class: 'maker' },
    el('h1', { tabindex: '-1' }, MESSAGES.makeDeck),
    el('p', {}, MESSAGES.makeHelp),
    existing ? el('p', { class: 'draft-note' }, el('a', { href: '#/edit/new' }, MESSAGES.continueDraft), ' ', el('span', { class: 'muted' }, MESSAGES.replacesDraft)) : null,
    el('section', { class: 'from-topic', 'aria-labelledby': 'from-topic-h' }, el('h2', { id: 'from-topic-h' }, MESSAGES.fromTopic), fields, how, el('div', { class: 'actions' }, makeButton), progress, status, result),
    keySection,
    el('section', { class: 'paste', 'aria-labelledby': 'paste-h' }, el('h2', { id: 'paste-h' }, MESSAGES.pasteTitle), el('label', { for: pasteId }, MESSAGES.pasteLabel), pasteBox, pasteMsg, el('div', { class: 'actions' }, useList, startEmpty)),
  );
  node.addEventListener('keydown', ignoreHeldKey, true);
  node.addEventListener('input', scrubInput, true);
  topicInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      if (!makeButton.hidden) void start();
    }
  });

  drawKey();
  drawHow();
  void check();
  const off = deps.onPersonChange(() => {
    // A make for one person never lands in another's editor (AC-62's rule, kept here from the start).
    if (makeCtl) cancel.click();
    void check();
  });
  return {
    node,
    dispose() {
      live = false;
      off();
      checkCtl?.abort();
      makeCtl?.abort();
      makeCtl = null;
    },
  };
}
