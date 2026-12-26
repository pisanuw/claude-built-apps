/**
 * A shared deck's page (`#/d/<code>`, AC-64 to AC-68): its title, card count and topic note, never its owner; the four
 * ways to play; "Make my own copy"; and "Report this deck" with its form. A hidden deck and a missing one each have
 * their own sentence (AC-67). Every text of the deck goes in as text (AC-74), its direction controls already taken
 * out where it was read (TR-sad-1).
 */
import { cardCount, MESSAGES, REASON_WORDS, REFUSAL_WORDS, shownTitle } from '../core/messages';
import { LIMITS } from '../core/limits';
import { routeHash, type DeckMode, type DeckRef } from '../core/router';
import type { DeckRefusal, SharedView } from '../lib/repository';
import { REPORT_REASONS, type ReportAnswer, type ReportReason } from '../lib/sharing';
import { button, el, ignoreHeldKey, scrubInput, type Screen } from './dom';
import { refusalNode, type Asker } from './saving';

/** What "Make my own copy" answered (AC-68). */
export type CopyOutcome = { kind: 'signIn' } | { kind: 'cancelled' } | { kind: 'done' } | { kind: 'refused'; refusal: DeckRefusal } | { kind: 'failed' } | { kind: 'stale' };

export interface SharedDeps {
  code: string;
  go: (hash: string) => void;
  /** "Make my own copy": signs in first, asks the adult question, copies, and opens the copy in the editor. */
  copy: (at: Asker) => Promise<CopyOutcome>;
  /** Sends a report; the page adds the device's reporter id and nothing else. */
  report: (reason: ReportReason, note: string | null) => Promise<ReportAnswer>;
  /** The codes reported from this page already: a second report sends nothing (AC-66). */
  reported: Set<string>;
  /** Press "Make my own copy" once drawn: the copy asked for before signing in (AC-68, AC-61's path). */
  resumeCopy?: boolean;
  /** Calls `fn` at every change of person; returns the call that stops it. */
  onPersonChange?: (fn: () => void) => () => void;
}

/** "This deck is under review..." or "This deck is not here...", with the link to the decks (AC-67). */
export function sharedGoneScreen(status: 'hidden' | 'not_found'): HTMLElement {
  return el(
    'section',
    { class: 'shared-gone' },
    el('h1', { tabindex: '-1' }, status === 'hidden' ? MESSAGES.sharedHidden : MESSAGES.sharedNotHere),
    el('p', {}, el('a', { href: '#/', class: 'button' }, MESSAGES.backToDecks)),
  );
}

let forms = 0;

export function sharedScreen(view: Extract<SharedView, { status: 'ok' }>, deps: SharedDeps): Screen {
  const ref: DeckRef = { kind: 'd', id: deps.code };
  const playable = view.cards.length >= LIMITS.minCardsToPlay;
  const mode = (m: DeckMode, label: string, primary = false) => button(label, () => deps.go(routeHash({ name: 'mode', deck: ref, mode: m })), { class: primary ? 'primary' : undefined });
  let live = true;

  // ---- Make my own copy ----
  const copyStatus = el('div', { class: 'copy-status', role: 'status' });
  let copying = false;
  const copyButton: HTMLButtonElement = button(MESSAGES.makeCopy, () => {
    if (copying) return;
    copying = true;
    copyStatus.replaceChildren(el('p', {}, MESSAGES.copying));
    void deps.copy({ host: node, opener: copyButton }).then((o) => {
      copying = false;
      if (!live || o.kind === 'stale' || o.kind === 'done') return;
      if (o.kind === 'cancelled') return void copyStatus.replaceChildren();
      if (o.kind === 'signIn') return void copyStatus.replaceChildren(el('p', { class: 'notice' }, MESSAGES.copySignIn), el('p', { class: 'muted small' }, MESSAGES.adultsOnly));
      if (o.kind === 'refused' && o.refusal.code === 'deck_hidden') return void copyStatus.replaceChildren(el('p', { role: 'alert' }, MESSAGES.copyHidden));
      if (o.kind === 'refused') return void copyStatus.replaceChildren(refusalNode(o.refusal));
      copyStatus.replaceChildren(el('p', { role: 'alert' }, REFUSAL_WORDS.failed));
    });
  });

  // ---- Report this deck ----
  const n = ++forms;
  const reportStatus = el('div', { class: 'report-status', role: 'status' });
  const why = el('p', { class: 'field-error', role: 'alert', hidden: true });
  const radios = REPORT_REASONS.map((r) => {
    const id = `report${n}-${r}`;
    const input = el('input', { type: 'radio', name: `report${n}`, id, value: r });
    return { input, row: el('p', { class: 'check-row' }, input, el('label', { for: id }, REASON_WORDS[r])) };
  });
  const noteId = `report${n}-note`;
  const note = el('textarea', { id: noteId, maxlength: String(LIMITS.reportNote), rows: '3', 'aria-describedby': `${noteId}-hint` });
  const send = button(MESSAGES.sendReport, () => void sendReport(), { class: 'primary' });
  const form = el(
    'div',
    { class: 'report-form', hidden: true },
    el('p', {}, MESSAGES.reportHelp),
    el('fieldset', {}, el('legend', {}, MESSAGES.reportReason), ...radios.map((x) => x.row)),
    el('label', { for: noteId }, MESSAGES.reportNote),
    note,
    el('p', { id: `${noteId}-hint`, class: 'muted small' }, MESSAGES.reportNoNames),
    why,
    el('div', { class: 'actions' }, send),
  );
  const reportButton: HTMLButtonElement = button(
    MESSAGES.reportDeck,
    () => {
      if (deps.reported.has(deps.code)) {
        form.hidden = true;
        reportButton.setAttribute('aria-expanded', 'false');
        return void reportStatus.replaceChildren(el('p', {}, MESSAGES.reportAlready));
      }
      form.hidden = !form.hidden;
      reportButton.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) radios[0].input.focus();
    },
    { 'aria-expanded': 'false', class: 'report-button' },
  );
  let sending = false;
  async function sendReport(): Promise<void> {
    if (sending) return;
    if (deps.reported.has(deps.code)) {
      form.hidden = true;
      return void reportStatus.replaceChildren(el('p', {}, MESSAGES.reportAlready));
    }
    const chosen = radios.find((x) => x.input.checked)?.input.value as ReportReason | undefined;
    if (!chosen) {
      why.textContent = MESSAGES.reportChoose;
      why.hidden = false;
      return void radios[0].input.focus();
    }
    why.hidden = true;
    const text = Array.from(note.value.trim()).slice(0, LIMITS.reportNote).join('');
    sending = true;
    reportStatus.replaceChildren(el('p', {}, MESSAGES.reportSending));
    let answer: ReportAnswer | null = null;
    try {
      answer = await deps.report(chosen, text || null);
    } catch {
      answer = null;
    }
    sending = false;
    if (!live) return;
    if (answer === null) return void reportStatus.replaceChildren(el('p', { role: 'alert' }, MESSAGES.reportFailed));
    if (answer === 'sent' || answer === 'already_reported') deps.reported.add(deps.code);
    form.hidden = true;
    reportButton.setAttribute('aria-expanded', 'false');
    const words = answer === 'sent' ? MESSAGES.reportThanks : answer === 'already_reported' ? MESSAGES.reportAlready : answer === 'under_review' ? MESSAGES.reportUnderReview : MESSAGES.sharedNotHere;
    reportStatus.replaceChildren(el('p', {}, words));
    reportButton.focus();
  }

  const node = el(
    'section',
    { class: 'deck-page shared-page' },
    el('h1', { tabindex: '-1', dir: 'auto' }, shownTitle(view.title)),
    el('p', { class: 'deck-count muted' }, cardCount(view.cards.length)),
    view.topic ? el('p', { class: 'topic', dir: 'auto' }, view.topic) : null,
    el('p', { class: 'muted small' }, MESSAGES.sharedNote),
    // TR-sad-4: a shared deck edited down below 5 cards says so, and offers no mode.
    playable
      ? el('div', { class: 'actions mode-buttons' }, mode('phone', MESSAGES.playOnPhone, true), mode('screen', MESSAGES.playOnScreen), mode('imposter', MESSAGES.playImposter), mode('print', MESSAGES.printCards))
      : el('p', { class: 'notice' }, MESSAGES.tooFewCards),
    el('div', { class: 'actions shared-actions' }, copyButton, reportButton),
    copyStatus,
    form,
    reportStatus,
    el('p', { class: 'muted small adults-line' }, MESSAGES.adultsOnly),
    el('p', {}, el('a', { href: '#/' }, MESSAGES.backToDecks)),
  );
  node.addEventListener('keydown', ignoreHeldKey, true);
  node.addEventListener('input', scrubInput, true);
  // R5b.2-3: what the copy answered was for the person who pressed it (a refusal names their deck count), so a change
  // of person clears it. A copy still under way is answered `stale`, and its page is drawn again.
  const stop = deps.onPersonChange?.(() => copyStatus.replaceChildren());
  return {
    node,
    mounted() {
      if (deps.resumeCopy) copyButton.click();
    },
    dispose: () => {
      live = false;
      stop?.();
    },
    // R5b.F1-1: an open report form holds a reason or a note being written.
    busy: () => !form.hidden,
  };
}
