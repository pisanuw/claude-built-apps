/**
 * A round on a phone with buttons (`#/<deck>/phone`; AC-3 to AC-5): "Start round", the 3-2-1 countdown, the play
 * screen (the word, the time left, the score, Correct and Pass), the pause when the page is hidden, and the results.
 * The clock is a monotonic `now` (performance.now in the page) read on every tick, never a count of ticks (AC-4).
 * Milestone 2 adds the setup's options, tilt, sound and teams to this screen.
 */
import { RoundTimer } from '../core/clock';
import { LIMITS } from '../core/limits';
import { countLine, MESSAGES } from '../core/messages';
import type { Rng } from '../core/random';
import { answer, currentCard, newRound, score, timeUp, type Answer, type Round } from '../core/round';
import { button, el } from './dom';

export interface RoundDeps {
  /** A monotonic clock in milliseconds. */
  now: () => number;
  /** A fresh random source for each round's shuffle. */
  rng: () => Rng;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  doc: Document;
}

export interface Screen {
  node: HTMLElement;
  dispose(): void;
}

type Phase = 'setup' | 'countdown' | 'playing' | 'paused' | 'results';

const TICK_MS = 100;

export function roundScreen(title: string, cards: readonly string[], onChooseAnother: () => void, deps: RoundDeps): Screen {
  const node = el('section', { class: 'round' });
  let phase: Phase = 'setup';
  let pausedFrom: 'countdown' | 'playing' = 'playing';
  let round: Round = newRound([], () => 0);
  let countdown = new RoundTimer(LIMITS.countdownSeconds * 1000, deps.now);
  let timer = new RoundTimer(LIMITS.defaultRoundSeconds * 1000, deps.now);
  let tick: unknown = null;
  // The play screen's parts, kept so an answer updates text and the focus stays on the button pressed.
  let wordEl: HTMLElement | null = null;
  let timeEl: HTMLElement | null = null;
  let scoreEl: HTMLElement | null = null;
  let countEl: HTMLElement | null = null;

  const stopTicking = () => {
    if (tick !== null) deps.clearInterval(tick);
    tick = null;
  };
  const startTicking = () => {
    stopTicking();
    tick = deps.setInterval(onTick, TICK_MS);
  };
  const heading = () => el('h1', { class: 'round-title', tabindex: '-1' }, title);
  const show = (...children: Node[]) => {
    node.replaceChildren(...children);
    const focus = node.querySelector<HTMLElement>('[data-autofocus]');
    focus?.focus();
  };

  function drawSetup(): void {
    phase = 'setup';
    show(
      heading(),
      el('p', {}, MESSAGES.roundHelp),
      el('p', { class: 'muted' }, `${LIMITS.defaultRoundSeconds} seconds a round.`),
      el('div', { class: 'actions' }, button(MESSAGES.startRound, startCountdown, { class: 'primary', 'data-autofocus': true })),
    );
  }

  function startCountdown(): void {
    round = newRound(cards, deps.rng());
    countdown = new RoundTimer(LIMITS.countdownSeconds * 1000, deps.now);
    timer = new RoundTimer(LIMITS.defaultRoundSeconds * 1000, deps.now);
    phase = 'countdown';
    countEl = el('div', { class: 'countdown', 'aria-live': 'off' }, String(LIMITS.countdownSeconds));
    show(heading(), el('div', { class: 'word-card' }, countEl));
    countdown.start();
    startTicking();
  }

  function drawPlaying(): void {
    phase = 'playing';
    timeEl = el('span', { class: 'time' }, '');
    scoreEl = el('span', { class: 'score' }, '');
    wordEl = el('div', { class: 'word', dir: 'auto' }, '');
    const correct = button(MESSAGES.correct, () => onAnswer('correct'), { class: 'correct', 'data-autofocus': true });
    const pass = button(MESSAGES.pass, () => onAnswer('pass'), { class: 'pass' });
    show(
      heading(),
      el('div', { class: 'round-status' }, timeEl, scoreEl),
      el('div', { class: 'word-card', role: 'region', 'aria-label': 'Word' }, wordEl),
      el('div', { class: 'answer-buttons' }, correct, pass),
    );
    updatePlaying();
  }

  function updatePlaying(): void {
    if (timeEl) timeEl.textContent = `Time left: ${timer.leftSeconds()}`;
    if (scoreEl) scoreEl.textContent = `Score: ${score(round)}`;
    if (wordEl) wordEl.textContent = currentCard(round) ?? '';
  }

  function onAnswer(a: Answer): void {
    if (phase !== 'playing') return;
    round = answer(round, a);
    if (round.ended) {
      timer.stop();
      drawResults();
      return;
    }
    updatePlaying();
  }

  function onTick(): void {
    if (phase === 'countdown') {
      if (countdown.checkEnd()) {
        timer.start();
        drawPlaying();
        return;
      }
      if (countEl) countEl.textContent = String(countdown.leftSeconds());
    } else if (phase === 'playing') {
      if (timer.checkEnd()) {
        round = timeUp(round);
        drawResults();
        return;
      }
      if (timeEl) timeEl.textContent = `Time left: ${timer.leftSeconds()}`;
    }
  }

  function pause(): void {
    if (phase !== 'countdown' && phase !== 'playing') return;
    pausedFrom = phase;
    countdown.pause();
    timer.pause();
    stopTicking();
    phase = 'paused';
    show(heading(), el('p', { class: 'paused', role: 'status' }, MESSAGES.paused), el('div', { class: 'actions' }, button(MESSAGES.resume, resume, { class: 'primary', 'data-autofocus': true })));
  }

  function resume(): void {
    if (phase !== 'paused') return;
    if (pausedFrom === 'countdown') {
      phase = 'countdown';
      countEl = el('div', { class: 'countdown' }, String(countdown.leftSeconds()));
      show(heading(), el('div', { class: 'word-card' }, countEl));
      countdown.start();
    } else {
      timer.start();
      drawPlaying();
    }
    startTicking();
  }

  function drawResults(): void {
    stopTicking();
    phase = 'results';
    const list = (words: readonly string[], label: string) =>
      el('div', {}, el('h2', {}, label), words.length ? el('ul', { 'aria-label': label }, ...words.map((w) => el('li', { dir: 'auto' }, w))) : el('p', { class: 'muted' }, 'None'));
    show(
      heading(),
      // The focus goes to the result line, not to "Play again", so an Enter pressed or held as the round ends does not
      // start the next round before the results are read (R1.1-3).
      el('p', { class: 'result-reason', role: 'status', tabindex: '-1', 'data-autofocus': true }, round.ended === 'deck' ? MESSAGES.deckDone : MESSAGES.timeUp),
      el('p', { class: 'count-line' }, countLine('Correct', round.correct.length)),
      el('p', { class: 'count-line' }, countLine('Passed', round.passed.length)),
      el('div', { class: 'results-lists' }, list(round.correct, 'Correct words'), list(round.passed, 'Passed words')),
      el('div', { class: 'actions' }, button(MESSAGES.playAgain, startCountdown, { class: 'primary' }), button(MESSAGES.chooseAnother, onChooseAnother)),
    );
  }

  // A held key repeats its keydown; on every button of this screen only the first press acts (S3-4, R1.1-3).
  node.addEventListener('keydown', ignoreHeldKey, true);
  const onVisibility = () => {
    if (deps.doc.visibilityState === 'hidden') pause();
  };
  deps.doc.addEventListener('visibilitychange', onVisibility);

  if (cards.length < LIMITS.minCardsToPlay) {
    node.replaceChildren(heading(), el('p', {}, MESSAGES.tooFewCards));
  } else {
    drawSetup();
  }

  return {
    node,
    dispose() {
      stopTicking();
      deps.doc.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

/** A held Enter or Space repeats its keydown: the repeats are cancelled, so a button acts once (S3-4, R1.1-3). */
function ignoreHeldKey(e: KeyboardEvent): void {
  if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
}
