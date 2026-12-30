/**
 * A round on a phone (`#/<deck>/phone`): the setup with its options (AC-26, AC-27), tilt and its permission (AC-21 to
 * AC-25), "Start round", the countdown, the play screen (the word, the time, the score, Correct and Pass, the
 * feedback), the pause when the page is hidden (AC-4), sound, vibration and the wake lock (AC-28, AC-29), the live
 * region (AC-30), the card themes and reduced motion (AC-31), the results, and teams that take turns (AC-32, AC-33).
 * The clock is a monotonic `now` read on every tick, never a count of ticks (AC-4).
 */
import { RoundTimer } from '../core/clock';
import { LIMITS } from '../core/limits';
import { countLine, MESSAGES, playingLine, SAY, scoreLine, upNextLine, winnerLine } from '../core/messages';
import type { Rng } from '../core/random';
import { answer, currentCard, newRound, score, timeUp, type Answer, type Round } from '../core/round';
import { readSettings, writeSettings, type Settings, type StorageLike } from '../core/settings';
import { newGame, playOff, recordRound, restart, result, upNext, type Game } from '../core/teams';
import { TiltMachine, uprightRotation, type QuarterTurn, type TiltSample } from '../core/tilt';
import { createHaptics, createWakeLock, type NavigatorLike } from '../lib/device';
import { createSound, type AudioContextCtor } from '../lib/sound';
import { createTiltSource, type TiltEnv, type TiltStatus } from '../lib/tilt-source';
import { button, el, ignoreHeldKey, type Child, type RoundEvents, type Screen } from './dom';
import { fitText } from './fit';
import { correctIcon, passIcon } from './icons';
import { scoreboard } from './scoreboard';
import { DEFAULT_TEAMS, setupView, type SetupView, type TeamsDraft } from './setup';

export interface RoundDeps {
  /** A monotonic clock in milliseconds. */
  now: () => number;
  /** A fresh random source for each round's shuffle. */
  rng: () => Rng;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
  doc: Document;
  /** The settings' storage; null where there is none. */
  storage: () => StorageLike | null;
  /** The AudioContext constructor, or undefined. */
  audio: () => AudioContextCtor | undefined;
  nav: NavigatorLike;
  /** Where tilt readings come from (the clock is `now`). */
  tilt: Omit<TiltEnv, 'now'>;
  /** `screen.orientation.angle`: 0 with the rotation lock on. */
  screenAngle: () => number;
  /** Each round's start and end (AC-69, AC-75). */
  events?: RoundEvents;
}

export type { Screen } from './dom';

type Phase = 'setup' | 'between' | 'countdown' | 'playing' | 'paused' | 'results' | 'final';

const TICK_MS = 100;
/** How long a tilt's feedback covers the card (AC-24), and a button's shows beside the word. */
export const FEEDBACK_MS = 700;
const FIXED_TURN: Record<Settings['direction'], QuarterTurn> = { auto: 0, upright: 0, left: 90, right: 270 };
/** A card longer than this is drawn smaller than its size's floor (AC-27 sets the floor for 12 characters or fewer). */
export const SHORT_CARD = 12;
/** The smallest size a turned word is fitted down to (R2.1-7). */
export const TURNED_MIN_PX = 16;
/** The class on `<html>` while a round's countdown, play or pause is on show (AC-90). */
export const ROUND_CLASS = 'sad-round';

export function roundScreen(title: string, cards: readonly string[], onChooseAnother: () => void, deps: RoundDeps): Screen {
  const node = el('section', { class: 'round' });
  const content = el('div', { class: 'round-body' });
  // One polite live region for the whole screen (AC-30): it outlives every redraw, so an announcement is not lost
  // when the screen changes under it. A new node each time, so the same words twice are said twice.
  const announcer = el('div', { class: 'visually-hidden announcer', role: 'status', 'aria-atomic': 'true' });
  node.append(content, announcer);
  const say = (text: string) => announcer.replaceChildren(el('span', {}, text));

  let settings: Settings = readSettings(deps.storage);
  let teamsDraft: TeamsDraft = { ...DEFAULT_TEAMS, names: [] };
  let game: Game | null = null;
  let lastRound: Round | null = null;

  let phase: Phase = 'setup';
  /**
   * AC-90 (CR-3): while the countdown, the play screen or the pause is on show, the page is marked, so that a phone
   * turned to landscape (a short window) draws the round alone, the card beside its controls, with no bar or footer.
   */
  const setPhase = (p: Phase) => {
    phase = p;
    node.dataset.phase = p;
    deps.doc.documentElement.classList.toggle(ROUND_CLASS, p === 'countdown' || p === 'playing' || p === 'paused');
  };
  let pausedFrom: 'countdown' | 'playing' = 'playing';
  let round: Round = newRound([], () => 0);
  let passLimit: Settings['passLimit'] = 'unlimited';
  let countdown = new RoundTimer(0, deps.now);
  let timer = new RoundTimer(settings.time * 1000, deps.now);
  let tick: unknown = null;
  let lastShown = 0;

  const sound = createSound(deps.audio, settings.sound);
  const haptics = createHaptics(deps.nav, settings.vibration);
  const wake = createWakeLock(deps.nav);

  let tiltStatus: TiltStatus = 'off';
  let tiltWords = '';
  let machine = TiltMachine.of(settings.sensitivity);
  let turn: QuarterTurn = 0;
  let flashUntil = 0;
  let flashFull = false;
  let flashTimer: unknown = null;

  // The parts of the screen on show, kept so an answer or a tick updates text and the focus stays where it is.
  let setup: SetupView | null = null;
  let countEl: HTMLElement | null = null;
  let timeEl: HTMLElement | null = null;
  let scoreEl: HTMLElement | null = null;
  let passesEl: HTMLElement | null = null;
  let wordEl: HTMLElement | null = null;
  let cardEl: HTMLElement | null = null;
  /** What the turned word was last fitted for (R2.1-7): the word, its turn, its size and the window. */
  let fittedFor = '';
  let feedbackEl: HTMLElement | null = null;
  let passButton: HTMLElement | null = null;
  let correctButton: HTMLElement | null = null;
  let tiltSlot: HTMLElement | null = null;

  const tilt = createTiltSource({ ...deps.tilt, now: deps.now }, { sample: onSample, change: onTiltChange });

  const applyLook = () => node.classList.toggle('reduce-motion', settings.motion === 'reduce');
  applyLook();

  const stopTicking = () => {
    if (tick !== null) deps.clearInterval(tick);
    tick = null;
  };
  const startTicking = () => {
    stopTicking();
    tick = deps.setInterval(onTick, TICK_MS);
  };
  const heading = (focus = false) => el('h1', { class: 'round-title', tabindex: '-1', 'data-autofocus': focus }, title);
  const show = (...children: Child[]) => {
    countEl = timeEl = scoreEl = passesEl = wordEl = cardEl = feedbackEl = passButton = correctButton = tiltSlot = null;
    setup = null;
    content.replaceChildren(...children.filter((c): c is Node | string => !!c));
    content.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  };

  // ---- settings and tilt ----

  function change<K extends keyof Settings>(key: K, value: Settings[K]): void {
    settings = { ...settings, [key]: value };
    // Read the stored object again and change only this field, so a change made in another tab is kept (R2.1-9).
    writeSettings(deps.storage, { ...readSettings(deps.storage), [key]: value });
    if (key === 'sound') sound.setOn(settings.sound);
    if (key === 'vibration') haptics.setOn(settings.vibration);
    if (key === 'motion') applyLook();
  }

  function toggleTilt(): void {
    if (tiltStatus === 'off') tilt.turnOn();
    else if (tiltStatus === 'on') tilt.turnOff();
  }

  function onTiltChange(status: TiltStatus, words: string): void {
    tiltStatus = status;
    tiltWords = words;
    if (status !== 'asking') {
      const playBy = status === 'on' ? 'tilt' : 'buttons';
      if (settings.playBy !== playBy) change('playBy', playBy);
    }
    if (words) say(words);
    setup?.setTilt(status === 'on', status === 'asking', words);
    if (tiltSlot) drawPlayTilt();
  }

  function onSample(s: TiltSample): void {
    if (phase !== 'playing' && phase !== 'countdown') return;
    if (settings.direction === 'auto') {
      const next = uprightRotation(s, deps.screenAngle(), turn);
      if (next !== turn) {
        turn = next;
        if (wordEl) wordEl.dataset.turn = String(turn);
      }
    }
    const event = machine.feed(s);
    // A tilt during the countdown, or while the last tilt's feedback covers the card, answers nothing.
    if (event && phase === 'playing') onAnswer(event, 'tilt');
  }

  // ---- the setup ----

  let firstSetup = true;
  function drawSetup(): void {
    setPhase('setup');
    game = null;
    lastRound = null;
    const view = setupView(title, {
      settings,
      teams: teamsDraft,
      change,
      changeTeams: (t) => (teamsDraft = t),
      toggleTilt,
      start: () => {
        if (teamsDraft.count > 0) {
          game = newGame(Array.from({ length: teamsDraft.count }, (_, i) => teamsDraft.names[i] ?? ''), teamsDraft.end);
          drawBetween();
        } else startCountdown();
      },
    });
    show(view.node);
    setup = view;
    if (firstSetup) {
      firstSetup = false;
      // Tilt was chosen last time: where the device asks no permission it is turned on again now; where it asks
      // (iOS), only a press of "Turn on tilt" may ask (AC-23).
      if (settings.playBy === 'tilt' && tiltStatus === 'off') {
        const ctor = deps.tilt.orientation();
        if (ctor && typeof ctor.requestPermission === 'function') tiltWords = MESSAGES.tiltAskLater;
        else tilt.turnOn();
      }
    }
    view.setTilt(tiltStatus === 'on', tiltStatus === 'asking', tiltWords);
  }

  // ---- a round ----

  function startCountdown(): void {
    // Called only from a click: the sound may start here (AC-28), and the wake lock is asked for (AC-29).
    sound.unlock();
    wake.request();
    deps.events?.started();
    round = newRound(cards, deps.rng(), { passCost: settings.passCost });
    passLimit = settings.passLimit;
    timer = new RoundTimer(settings.time * 1000, deps.now);
    machine = TiltMachine.of(settings.sensitivity);
    turn = 0;
    flashUntil = 0;
    if (settings.countdown === 0) {
      beginPlay();
      return;
    }
    countdown = new RoundTimer(settings.countdown * 1000, deps.now);
    drawCountdown();
    say(String(countdown.leftSeconds()));
    countdown.start();
    startTicking();
  }

  function drawCountdown(): void {
    lastShown = countdown.leftSeconds();
    const count = el('div', { class: 'countdown', 'aria-hidden': 'true' }, String(lastShown));
    // The heading keeps the focus during the countdown, so it does not fall to the page (Manager's note on M1).
    show(heading(true), game ? el('p', { class: 'team-turn' }, playingLine(game.teams[upNext(game) ?? 0].name)) : null, el('div', { class: 'word-card', 'data-card': settings.theme }, count));
    countEl = count;
    setPhase('countdown');
  }

  function beginPlay(): void {
    timer.start();
    lastShown = timer.leftSeconds();
    drawPlaying();
    say(MESSAGES.go);
    startTicking();
  }

  const passesLeft = () => (passLimit === 'unlimited' ? Number.POSITIVE_INFINITY : passLimit - round.passed.length);

  function drawPlaying(): void {
    const time = el('span', { class: 'time' }, '');
    const sc = el('span', { class: 'score' }, '');
    const passes = el('span', { class: 'passes' }, '');
    const word = el('div', { class: 'word', dir: 'auto' }, '');
    // A new word element has no fitted size yet: fit it again even for the same word (R4.1-1, after Resume).
    fittedFor = '';
    const region = el('div', { class: 'word-region', role: 'region', 'aria-label': 'Word' }, word);
    const fb = el('div', { class: 'feedback', hidden: true });
    const card = el('div', { class: 'word-card', 'data-card': settings.theme }, region, fb);
    const correct = el('button', { type: 'button', class: 'correct', 'data-autofocus': true }, correctIcon(), MESSAGES.correct);
    correct.addEventListener('click', () => onAnswer('correct', 'button'));
    const pass = el('button', { type: 'button', class: 'pass' }, passIcon(), MESSAGES.pass);
    pass.addEventListener('click', () => onAnswer('pass', 'button'));
    const slot = el('div', { class: 'tilt-slot' });
    show(
      heading(),
      game ? el('p', { class: 'team-turn' }, playingLine(game.teams[upNext(game) ?? 0].name)) : null,
      el('div', { class: 'round-status' }, time, sc, passLimit === 'unlimited' ? null : passes),
      card,
      el('div', { class: 'answer-buttons' }, correct, pass),
      slot,
    );
    timeEl = time;
    scoreEl = sc;
    passesEl = passLimit === 'unlimited' ? null : passes;
    wordEl = word;
    cardEl = card;
    feedbackEl = fb;
    correctButton = correct;
    passButton = pass;
    tiltSlot = slot;
    setPhase('playing');
    drawPlayTilt();
    updatePlaying();
  }

  function drawPlayTilt(): void {
    if (!tiltSlot) return;
    const hadFocus = tiltSlot.contains(deps.doc.activeElement);
    if (tiltStatus === 'off') {
      tiltSlot.replaceChildren();
      if (hadFocus) correctButton?.focus();
      return;
    }
    const b = button(MESSAGES.turnOffTilt, toggleTilt, { class: 'tilt-toggle' });
    if (tiltStatus === 'asking') b.setAttribute('aria-disabled', 'true');
    tiltSlot.replaceChildren(b);
    if (hadFocus) b.focus();
  }

  function updatePlaying(): void {
    if (timeEl) timeEl.textContent = `Time left: ${timer.leftSeconds()}`;
    if (scoreEl) scoreEl.textContent = scoreLine(score(round));
    if (wordEl) {
      const w = currentCard(round) ?? '';
      wordEl.textContent = w;
      wordEl.className = `word size-${settings.textSize}${Array.from(w).length > SHORT_CARD ? ' long' : ''}`;
      wordEl.dataset.turn = String(settings.direction === 'auto' ? turn : FIXED_TURN[settings.direction]);
      fitTurned(wordEl, w);
    }
    const left = passesLeft();
    if (passesEl) passesEl.textContent = left > 0 ? `Passes left: ${left}` : MESSAGES.noPassesLeft;
    if (passButton) {
      if (left > 0) passButton.removeAttribute('aria-disabled');
      else passButton.setAttribute('aria-disabled', 'true');
    }
  }

  /**
   * R2.1-7: a word turned a quarter is drawn turned (the stylesheet's rotate), so its lines run across the card's width;
   * a long one at a large size is wider than the card once turned. Its size steps down from the text size's until the
   * card holds it: the card's scroll size counts the turned box (a transform adds to the scrollable overflow). An
   * upright word keeps the stylesheet's size.
   */
  function fitTurned(word: HTMLElement, w: string): void {
    const turned = word.dataset.turn === '90' || word.dataset.turn === '270';
    const view = deps.doc.defaultView;
    const key = `${w}|${word.dataset.turn}|${word.className}|${view?.innerWidth}x${view?.innerHeight}`;
    if (key === fittedFor) return;
    fittedFor = key;
    word.style.fontSize = '';
    const card = cardEl;
    if (!turned || !card || !view) return;
    const base = parseFloat(view.getComputedStyle(word).fontSize);
    if (!(base > 0)) return;
    const steps: number[] = [];
    for (let px = base; px > TURNED_MIN_PX; px *= 0.9) steps.push(Math.round(px));
    steps.push(TURNED_MIN_PX);
    fitText([word], steps, 'px', () => card.scrollWidth > card.clientWidth + 1 || card.scrollHeight > card.clientHeight + 1);
  }

  function showFeedback(a: Answer, full: boolean): void {
    if (!cardEl || !feedbackEl) return;
    flashUntil = deps.now() + FEEDBACK_MS;
    flashFull = full;
    if (flashTimer !== null) deps.tilt.clearTimeout(flashTimer);
    flashTimer = deps.tilt.setTimeout(clearFeedback, FEEDBACK_MS);
    // A fresh node each time, so the flash's animation starts again.
    const fb = el('div', { class: `feedback feedback-${a}` }, a === 'correct' ? correctIcon() : passIcon(), el('span', {}, a === 'correct' ? MESSAGES.correct : MESSAGES.pass));
    feedbackEl.replaceWith(fb);
    feedbackEl = fb;
    cardEl.classList.remove('fb-full', 'fb-band', 'fb-correct', 'fb-pass');
    cardEl.classList.add(full ? 'fb-full' : 'fb-band', `fb-${a}`);
  }

  function clearFeedback(): void {
    if (flashTimer !== null) deps.tilt.clearTimeout(flashTimer);
    flashTimer = null;
    flashUntil = 0;
    flashFull = false;
    if (feedbackEl) {
      const fb = el('div', { class: 'feedback', hidden: true });
      feedbackEl.replaceWith(fb);
      feedbackEl = fb;
    }
    cardEl?.classList.remove('fb-full', 'fb-band', 'fb-correct', 'fb-pass');
  }

  function onAnswer(a: Answer, from: 'tilt' | 'button'): void {
    if (phase !== 'playing') return;
    // While a tilt's feedback covers the card the next word is not on show, so nothing answers it.
    if (flashFull && deps.now() < flashUntil) return;
    if (a === 'pass' && passesLeft() <= 0) {
      say(MESSAGES.noPassesLeft);
      return;
    }
    round = answer(round, a);
    if (a === 'correct') {
      sound.correct();
      haptics.correct();
      say(SAY.correct(score(round)));
    } else {
      sound.pass();
      haptics.pass();
      say(SAY.pass);
    }
    if (round.ended) {
      timer.stop();
      endRound();
      return;
    }
    showFeedback(a, from === 'tilt');
    updatePlaying();
  }

  function onTick(): void {
    if (phase === 'countdown') {
      if (countdown.checkEnd()) {
        beginPlay();
        return;
      }
      const n = countdown.leftSeconds();
      if (countEl) countEl.textContent = String(n);
      if (n !== lastShown) say(String(n));
      lastShown = n;
    } else if (phase === 'playing') {
      if (timer.checkEnd()) {
        round = timeUp(round);
        endRound();
        return;
      }
      const n = timer.leftSeconds();
      if (timeEl) timeEl.textContent = `Time left: ${n}`;
      // The marks are crossed, not hit: a tick that comes late still says them and still ticks (R2.1-6).
      for (const mark of [30, 10]) if (lastShown > mark && n <= mark) say(SAY.secondsLeft(mark));
      if (n < lastShown && n <= 5 && n >= 1) sound.tick();
      lastShown = n;
    }
  }

  function pause(): void {
    if (phase !== 'countdown' && phase !== 'playing') return;
    clearFeedback();
    pausedFrom = phase;
    countdown.pause();
    timer.pause();
    stopTicking();
    wake.release();
    show(heading(), el('p', { class: 'paused' }, MESSAGES.paused), el('div', { class: 'actions' }, button(MESSAGES.resume, resume, { class: 'primary', 'data-autofocus': true })));
    setPhase('paused');
    say(SAY.paused);
  }

  function resume(): void {
    if (phase !== 'paused') return;
    // The phone was in the hand to press "Resume": the next tilt counts only once it is held upright again (R2.1-1).
    machine.reset();
    sound.unlock();
    wake.request();
    if (pausedFrom === 'countdown') {
      drawCountdown();
      countdown.start();
    } else {
      timer.start();
      lastShown = timer.leftSeconds();
      drawPlaying();
    }
    startTicking();
  }

  function endRound(): void {
    clearFeedback();
    stopTicking();
    wake.release();
    sound.end();
    haptics.end();
    say(SAY.end(round.ended === 'deck' ? 'deck' : 'time', round.correct.length, round.passed.length));
    lastRound = round;
    deps.events?.finished();
    if (game) {
      game = recordRound(game, score(round));
      if (result(game)) drawFinal();
      else drawBetween();
    } else drawResults();
  }

  // ---- results, between rounds, the end of a game ----

  /** The last round's result: the focus goes to its first line, not to a button, so a held key starts nothing. */
  function roundSummary(r: Round, focus: boolean): Child[] {
    const list = (words: readonly string[], label: string) =>
      el('div', {}, el('h2', {}, label), words.length ? el('ul', { 'aria-label': label }, ...words.map((w) => el('li', { dir: 'auto' }, w))) : el('p', { class: 'muted' }, 'None'));
    return [
      el('p', { class: 'result-reason', tabindex: '-1', 'data-autofocus': focus }, r.ended === 'deck' ? MESSAGES.deckDone : MESSAGES.timeUp),
      el('p', { class: 'count-line' }, countLine('Correct', r.correct.length)),
      el('p', { class: 'count-line' }, countLine('Passed', r.passed.length)),
      r.passCost ? el('p', { class: 'score-line' }, scoreLine(score(r))) : null,
      r.passCost ? el('p', { class: 'muted pass-cost' }, MESSAGES.passCostNote) : null,
      el('div', { class: 'results-lists' }, list(r.correct, 'Correct words'), list(r.passed, 'Passed words')),
    ];
  }

  function drawResults(): void {
    show(
      heading(),
      ...roundSummary(round, true),
      el('div', { class: 'actions' }, button(MESSAGES.playAgain, startCountdown, { class: 'primary' }), button(MESSAGES.chooseAnother, onChooseAnother)),
    );
    setPhase('results');
  }

  function drawBetween(): void {
    if (!game) return;
    const next = upNext(game) ?? 0;
    show(
      heading(),
      ...(lastRound ? roundSummary(lastRound, true) : []),
      el('h2', { class: 'up-next', tabindex: '-1', 'data-autofocus': !lastRound }, upNextLine(game.teams[next].name)),
      scoreboard(game),
      el('div', { class: 'actions' }, button(MESSAGES.startRound, startCountdown, { class: 'primary' }), button(MESSAGES.newGame, drawSetup)),
    );
    setPhase('between');
  }

  function drawFinal(): void {
    if (!game) return;
    const r = result(game)!;
    const g = game;
    show(
      heading(),
      el('h2', { class: 'winner', tabindex: '-1', 'data-autofocus': true }, winnerLine(
          r.winners.map((i) => g.teams[i].name),
          g.inPlayoff,
        )),
      scoreboard(g),
      el(
        'div',
        { class: 'actions' },
        r.tie
          ? button(
              MESSAGES.oneMoreRound,
              () => {
                game = playOff(g);
                lastRound = null;
                drawBetween();
              },
              { class: 'primary' },
            )
          : null,
        button(
          MESSAGES.playAgainTeams,
          () => {
            game = restart(g);
            lastRound = null;
            drawBetween();
          },
          { class: r.tie ? '' : 'primary' },
        ),
        button(MESSAGES.newGame, drawSetup),
        button(MESSAGES.chooseAnother, onChooseAnother),
      ),
      ...(lastRound ? roundSummary(lastRound, false) : []),
    );
    setPhase('final');
  }

  // A held key repeats its keydown; on every button of this screen only the first press acts (S3-4, R1.1-3).
  node.addEventListener('keydown', ignoreHeldKey, true);
  const onVisibility = () => {
    if (deps.doc.visibilityState === 'hidden') pause();
    else if (phase === 'paused' || phase === 'countdown' || phase === 'playing') wake.request();
  };
  deps.doc.addEventListener('visibilitychange', onVisibility);

  if (cards.length < LIMITS.minCardsToPlay) {
    content.replaceChildren(heading(), el('p', {}, MESSAGES.tooFewCards));
  } else {
    drawSetup();
  }

  return {
    node,
    dispose() {
      stopTicking();
      clearFeedback();
      tilt.dispose();
      sound.close();
      wake.release();
      deps.doc.removeEventListener('visibilitychange', onVisibility);
      deps.doc.documentElement.classList.remove(ROUND_CLASS);
    },
  };
}
