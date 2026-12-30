/**
 * The classroom screen (`#/<deck>/screen`, AC-39 to AC-41): one big word for a projector, a timer bar with a big
 * number, the active team and the scoreboard, and the controls, each a visible button with its keys written on it
 * (a presentation remote's Page Down and Page Up among them). "Back" takes the last answer back, "B" blanks the word,
 * "Show clue" shows the card's hint, "Next word every N seconds" moves on by itself and counts the word as passed, and
 * "F" asks for full screen. While a round is on, the page shows nothing else: the top bar and the deploy's footer are
 * hidden (the class `sad-stage` on `<html>`), so the word and the controls fit the viewport with no scroll.
 */
import { RoundTimer } from '../core/clock';
import type { PlayDeck } from '../core/deck';
import { countLine, MESSAGES, playingLine, SAY, upNextLine, winnerLine } from '../core/messages';
import type { Rng } from '../core/random';
import { answer, currentCard, currentIndex, newRound, score, timeUp, undo, type Answer, type Round } from '../core/round';
import { CHOICES, readSettings, writeSettings, type StorageLike } from '../core/settings';
import { newGame, playOff, recordRound, restart, result, totals, upNext, type Game } from '../core/teams';
import { createSound, type AudioContextCtor } from '../lib/sound';
import { button, el, ignoreHeldKey, type Child, type RoundEvents, type Screen } from './dom';
import { fitText, type Overflows } from './fit';
import { scoreboard } from './scoreboard';
import { DEFAULT_TEAMS, WORDS, checkbox, select, teamsFieldset, type TeamsDraft } from './setup';

/** The Fullscreen API, or null where the browser has none (the button is then not drawn, AC-41). */
export interface Fullscreen {
  toggle(): void;
}

export function browserFullscreen(doc: Document): Fullscreen | null {
  const root = doc.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
  if (!doc.fullscreenEnabled || typeof root.requestFullscreen !== 'function') return null;
  return {
    toggle() {
      try {
        if (doc.fullscreenElement) void doc.exitFullscreen().catch(() => undefined);
        else void root.requestFullscreen().catch(() => undefined);
      } catch {
        /* refused: the page stays as it is */
      }
    },
  };
}

export interface ClassroomDeps {
  now: () => number;
  rng: () => Rng;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
  doc: Document;
  storage: () => StorageLike | null;
  audio: () => AudioContextCtor | undefined;
  fullscreen: Fullscreen | null;
  /** The deck page's hash, for "Back to the deck". */
  backHash: string;
  /** How the word's overflow is measured (the browser's scroll sizes; a fake in jsdom). */
  overflows?: Overflows;
  /** Each round's start and end (AC-69, AC-75). */
  events?: RoundEvents;
}

/** "Next word every N seconds" (AC-41): 0 is off. */
export const AUTO_NEXT = [0, 5, 10, 15, 30] as const;
/** The class on `<html>` while a round is on the classroom screen. */
export const STAGE_CLASS = 'sad-stage';

type Action = 'correct' | 'pass' | 'back' | 'blank' | 'fullscreen' | 'timer' | 'keys';

/** AC-40: the keys, by `KeyboardEvent.key`. */
export const KEYS: Readonly<Record<string, Action>> = {
  ArrowRight: 'correct',
  PageDown: 'correct',
  ' ': 'correct',
  ArrowDown: 'pass',
  p: 'pass',
  P: 'pass',
  ArrowLeft: 'back',
  PageUp: 'back',
  b: 'blank',
  B: 'blank',
  '.': 'blank',
  f: 'fullscreen',
  F: 'fullscreen',
  t: 'timer',
  T: 'timer',
  '?': 'keys',
};

/** The keys as written on the buttons and in the key list. */
const KEY_WORDS: Record<Action, string> = {
  correct: '→  PgDn  Space',
  pass: '↓  P',
  back: '←  PgUp',
  blank: 'B  .',
  fullscreen: 'F',
  timer: 'T',
  keys: '?',
};
const SHORTCUTS: Record<Action, string> = {
  correct: 'ArrowRight PageDown Space',
  pass: 'ArrowDown P',
  back: 'ArrowLeft PageUp',
  blank: 'B .',
  fullscreen: 'F',
  timer: 'T',
  keys: 'Shift+?',
};

const TICK_MS = 100;
/** The smallest the word is drawn when it must shrink to fit (a 40-character card at 1024 x 768 is about 56 px). */
const MIN_WORD_PX = 24;
/** AC-39's least height for a word of 12 characters or fewer at 1280 x 720. */
const SHORT_WORD_PX = 96;

/** A card of this many characters or fewer is a short word (AC-39's 96 px). */
const SHORT_CARD = 12;

/**
 * The sizes a classroom word tries, largest first: steps of 5 % from its CSS size, down to 24 px, or for a short word
 * (12 characters or fewer) down to AC-39's 96 px, with 96 among them; a CSS size already at or under the floor is the
 * only step. A short word that fits no step whole (twelve
 * wide capitals in a wide font) then breaks onto a second line at the largest step that fits (`fitText`), so it never
 * goes below 96 px.
 */
export function wordSteps(base: number, short: boolean): number[] {
  if (!(base > 0)) return [];
  const floor = short && base > SHORT_WORD_PX ? SHORT_WORD_PX : MIN_WORD_PX;
  // At or under the floor (a window under about 436 px): the CSS size is the one step, so a word too long for a
  // line may still break rather than be cut (R3.1-6).
  if (base <= floor) return [base];
  const steps: number[] = [];
  for (let px = base; px > floor; px *= 0.95) steps.push(Math.floor(px));
  steps.push(floor);
  return [...new Set(steps)];
}

/** True for a field that takes typing: the keys do nothing there (AC-40). */
function isTextField(t: EventTarget | null): boolean {
  const e = t as HTMLElement | null;
  if (!e || typeof e.closest !== 'function') return false;
  return !!e.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}

export function classroomScreen(deck: PlayDeck, deps: ClassroomDeps): Screen {
  const node = el('section', { class: 'classroom' });
  const content = el('div', { class: 'classroom-body' });
  const announcer = el('div', { class: 'visually-hidden announcer', role: 'status', 'aria-atomic': 'true' });
  node.append(content, announcer);
  const say = (text: string) => announcer.replaceChildren(el('span', {}, text));
  const texts = deck.cards.map((c) => c.t);

  let settings = readSettings(deps.storage);
  let autoNext: number = 0;
  let teamsDraft: TeamsDraft = { ...DEFAULT_TEAMS, names: [] };
  let game: Game | null = null;
  const sound = createSound(deps.audio, settings.sound);

  type Phase = 'setup' | 'playing' | 'between' | 'results' | 'final';
  let phase: Phase = 'setup';
  let round: Round = newRound([], () => 0);
  let timer = new RoundTimer(0, deps.now);
  let tick: unknown = null;
  let lastShown = 0;
  let lastElapsed = 0;
  let wordAge = 0;
  let blank = false;
  let clueOn = false;
  let keysOpen = false;
  let spaceDown = false;
  let mounted = false;
  let lastRound: Round | null = null;

  // The stage's parts, while a round is on.
  let stage: {
    fill: HTMLElement;
    num: HTMLElement;
    paused: HTMLElement;
    team: HTMLElement | null;
    score: HTMLElement;
    box: HTMLElement;
    word: HTMLElement;
    hint: HTMLElement;
    hidden: HTMLElement;
    buttons: Partial<Record<Action | 'clue', HTMLButtonElement>>;
    keyList: HTMLElement;
  } | null = null;

  const setStage = (on: boolean) => deps.doc.documentElement.classList.toggle(STAGE_CLASS, on);
  const show = (...children: Child[]) => {
    stage = null;
    content.replaceChildren(...children.filter((c): c is Node | string => !!c));
    content.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  };
  const stopTick = () => {
    if (tick !== null) deps.clearInterval(tick);
    tick = null;
  };
  const back = () => el('a', { href: deps.backHash, class: 'button' }, MESSAGES.backToDeck);

  // ---- the setup ----

  function change<K extends 'time' | 'sound'>(key: K, value: (typeof settings)[K]): void {
    settings = { ...settings, [key]: value };
    writeSettings(deps.storage, { ...readSettings(deps.storage), [key]: value });
    if (key === 'sound') sound.setOn(settings.sound);
  }

  function drawSetup(): void {
    phase = 'setup';
    setStage(false);
    stopTick();
    game = null;
    lastRound = null;
    const start = button(teamsDraft.count ? MESSAGES.startGame : MESSAGES.startRound, begin, { class: 'primary', 'data-autofocus': true });
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
      el('h2', {}, 'Classroom screen'),
      el('p', {}, MESSAGES.screenHelp),
      el('div', { class: 'actions' }, start, back()),
      el(
        'fieldset',
        {},
        el('legend', {}, 'The round'),
        select('Round time', settings.time, CHOICES.time, WORDS.time, (v) => change('time', v), 'time'),
        select('Next word every', autoNext, AUTO_NEXT, (n) => (n === 0 ? 'Off' : `${n} seconds`), (n) => (autoNext = n), 'autonext'),
        checkbox('Sound', settings.sound, (v) => change('sound', v), 'sound'),
      ),
      teamsFieldset(teamsDraft, (t) => {
        teamsDraft = t;
        start.textContent = t.count ? MESSAGES.startGame : MESSAGES.startRound;
      }),
    );
  }

  function begin(): void {
    sound.unlock();
    if (teamsDraft.count > 0) {
      game = newGame(Array.from({ length: teamsDraft.count }, (_, i) => teamsDraft.names[i] ?? ''), teamsDraft.end);
      drawBetween();
    } else startRound();
  }

  // ---- a round on the stage ----

  function startRound(): void {
    // Called from a click: the sound may start here.
    sound.unlock();
    deps.events?.started();
    round = newRound(texts, deps.rng(), { passCost: 0 });
    timer = new RoundTimer(settings.time * 1000, deps.now);
    blank = false;
    keysOpen = false;
    wordAge = 0;
    lastElapsed = 0;
    timer.start();
    drawStage();
    lastShown = timer.leftSeconds();
    tick = deps.setInterval(onTick, TICK_MS);
    say(MESSAGES.go);
  }

  function control(action: Action | 'clue', label: string, onClick: () => void): HTMLButtonElement {
    const keys = action === 'clue' ? null : KEY_WORDS[action];
    const b = el(
      'button',
      { type: 'button', class: `stage-button stage-${action}`, 'aria-keyshortcuts': action === 'clue' ? undefined : SHORTCUTS[action] },
      el('span', { class: 'stage-label' }, label),
      keys ? el('kbd', { 'aria-hidden': 'true' }, keys) : null,
    );
    b.addEventListener('click', onClick);
    return b;
  }

  function drawStage(): void {
    phase = 'playing';
    setStage(true);
    const fill = el('div', { class: 'timer-fill' });
    const num = el('span', { class: 'timer-num', 'aria-hidden': 'true' }, '');
    const paused = el('span', { class: 'stage-paused', hidden: true }, MESSAGES.paused);
    const team = game ? el('span', { class: 'stage-team', dir: 'auto' }, playingLine(game.teams[upNext(game) ?? 0].name)) : null;
    const scoreEl = el('div', { class: 'stage-score' });
    const word = el('div', { class: 'stage-word', dir: 'auto' });
    const hint = el('div', { class: 'stage-hint', dir: 'auto', hidden: true });
    const hidden = el('div', { class: 'stage-hidden', hidden: true }, 'Word hidden');
    const box = el('div', { class: 'stage-word-box', role: 'region', 'aria-label': 'Word' }, word, hint, hidden);
    const buttons: Partial<Record<Action | 'clue', HTMLButtonElement>> = {
      correct: control('correct', MESSAGES.correct, () => act('correct')),
      pass: control('pass', MESSAGES.pass, () => act('pass')),
      back: control('back', 'Back', () => act('back')),
      blank: control('blank', 'Hide word', () => act('blank')),
      clue: control('clue', 'Show clue', () => toggleClue()),
      timer: control('timer', 'Pause timer', () => act('timer')),
      ...(deps.fullscreen ? { fullscreen: control('fullscreen', 'Full screen', () => act('fullscreen')) } : {}),
      keys: control('keys', 'Keys', () => act('keys')),
    };
    buttons.correct!.dataset.autofocus = '';
    const keyList = el(
      'div',
      { class: 'key-list', role: 'region', 'aria-label': 'Keys', hidden: true },
      el('h2', {}, 'Keys'),
      el(
        'dl',
        {},
        ...(
          [
            ['correct', 'Correct (the next word)'],
            ['pass', 'Pass'],
            ['back', 'Back (takes the last answer back)'],
            ['blank', 'Hide or show the word'],
            ['timer', 'Start or pause the timer'],
            ...(deps.fullscreen ? [['fullscreen', 'Full screen']] : []),
            ['keys', 'Show or hide this list'],
          ] as [Action, string][]
        ).flatMap(([a, words]) => [el('dt', {}, KEY_WORDS[a]), el('dd', {}, words)]),
      ),
      button('Close', () => act('keys')),
    );
    show(
      el(
        'div',
        { class: 'stage' },
        // One heading for the page while the top bar is hidden; for screen readers only (Manager's observation 3 on M3).
        el('h1', { class: 'visually-hidden', dir: 'auto' }, MESSAGES.stageHeading(deck.title)),
        el('div', { class: 'stage-top' }, el('div', { class: 'timer-bar', 'aria-hidden': 'true' }, fill), el('div', { class: 'stage-info' }, num, team, paused)),
        scoreEl,
        box,
        el('div', { class: 'stage-controls' }, ...Object.values(buttons), el('a', { href: deps.backHash, class: 'button stage-exit' }, MESSAGES.backToDeck)),
        keyList,
      ),
    );
    stage = { fill, num, paused, team, score: scoreEl, box, word, hint, hidden, buttons, keyList };
    updateStage();
  }

  function updateStage(): void {
    if (!stage) return;
    const left = timer.leftSeconds();
    stage.num.textContent = String(left);
    stage.fill.style.width = `${timer.limitMs ? (100 * timer.leftMs()) / timer.limitMs : 0}%`;
    stage.paused.hidden = timer.running || timer.ended;
    stage.buttons.timer!.querySelector('.stage-label')!.textContent = timer.running ? 'Pause timer' : 'Start timer';
    // The scoreboard: the teams' totals with the active team's round so far, or this round's counts.
    if (game) {
      const g = game;
      const active = upNext(g) ?? 0;
      const t = totals(g);
      stage.score.replaceChildren(
        el(
          'ul',
          { class: 'stage-teams', 'aria-label': MESSAGES.scoreboard },
          ...g.teams.map((team, i) =>
            el('li', { class: i === active ? 'active' : '', 'aria-current': i === active ? 'true' : undefined }, el('span', { dir: 'auto' }, team.name), ` ${i === active ? t[i] + score(round) : t[i]}`),
          ),
        ),
      );
    } else {
      stage.score.replaceChildren(el('span', {}, countLine('Correct', round.correct.length)), el('span', {}, countLine('Passed', round.passed.length)));
    }
    const i = currentIndex(round);
    const card = i === null ? null : deck.cards[i];
    stage.word.textContent = card ? card.t : '';
    stage.word.classList.toggle('long', !!card && Array.from(card.t).length > SHORT_CARD);
    // "Show clue" on a card with no clue says so, rather than nothing (Manager's observation 2 on M3).
    const hint = clueOn && card ? (card.h ?? MESSAGES.noClue) : '';
    stage.hint.textContent = hint;
    stage.hint.classList.toggle('no-clue', clueOn && !!card && !card.h);
    stage.hint.hidden = blank || !hint;
    stage.word.hidden = blank;
    stage.hidden.hidden = !blank;
    stage.buttons.blank!.querySelector('.stage-label')!.textContent = blank ? 'Show word' : 'Hide word';
    stage.buttons.clue!.querySelector('.stage-label')!.textContent = clueOn ? 'Hide clue' : 'Show clue';
    stage.keyList.hidden = !keysOpen;
    fit();
  }

  /** AC-39: the word shrinks from its size until it and the clue fit the box; a word too long for a line wraps. */
  function fit(): void {
    if (!mounted || !stage || blank) return;
    const { word, box } = stage;
    word.style.fontSize = '';
    const base = parseFloat(deps.doc.defaultView?.getComputedStyle(word).fontSize ?? '');
    const steps = wordSteps(base, Array.from(word.textContent ?? '').length <= SHORT_CARD);
    const over = deps.overflows ?? ((w: HTMLElement) => w.scrollWidth > w.clientWidth || box.scrollHeight > box.clientHeight);
    fitText([word], steps, 'px', over);
  }

  function act(a: Action): void {
    if (phase !== 'playing') return;
    switch (a) {
      case 'correct':
      case 'pass':
        onAnswer(a);
        break;
      case 'back': {
        const before = round;
        round = undo(round);
        if (round !== before) {
          wordAge = 0;
          say('Back');
          updateStage();
        }
        break;
      }
      case 'blank':
        blank = !blank;
        updateStage();
        break;
      case 'timer':
        if (timer.running) {
          timer.pause();
          say(MESSAGES.paused);
        } else {
          sound.unlock();
          timer.start();
          lastElapsed = timer.elapsedMs();
        }
        updateStage();
        break;
      case 'fullscreen':
        deps.fullscreen?.toggle();
        break;
      case 'keys':
        keysOpen = !keysOpen;
        updateStage();
        if (keysOpen) stage?.keyList.querySelector('button')?.focus();
        else stage?.buttons.keys?.focus();
        break;
    }
  }

  function toggleClue(): void {
    clueOn = !clueOn;
    updateStage();
  }

  function onAnswer(a: Answer): void {
    if (currentCard(round) === null) return;
    round = answer(round, a);
    wordAge = 0;
    if (a === 'correct') {
      sound.correct();
      say(SAY.correct(score(round)));
    } else {
      sound.pass();
      say(SAY.pass);
    }
    if (round.ended) {
      timer.stop();
      endRound();
      return;
    }
    updateStage();
  }

  function onTick(): void {
    if (phase !== 'playing') return;
    if (timer.checkEnd()) {
      round = timeUp(round);
      endRound();
      return;
    }
    // AC-41: a word on show (not blanked) for N seconds of running time moves on and counts as passed.
    const elapsed = timer.elapsedMs();
    if (!blank) wordAge += elapsed - lastElapsed;
    lastElapsed = elapsed;
    if (autoNext && wordAge >= autoNext * 1000) {
      onAnswer('pass');
      if (phase !== 'playing') return;
    }
    const n = timer.leftSeconds();
    for (const mark of [30, 10]) if (lastShown > mark && n <= mark) say(SAY.secondsLeft(mark));
    if (n < lastShown && n <= 5 && n >= 1) sound.tick();
    lastShown = n;
    if (stage) {
      stage.num.textContent = String(n);
      stage.fill.style.width = `${(100 * timer.leftMs()) / timer.limitMs}%`;
    }
  }

  function endRound(): void {
    stopTick();
    sound.end();
    say(SAY.end(round.ended === 'deck' ? 'deck' : 'time', round.correct.length, round.passed.length));
    lastRound = round;
    setStage(false);
    deps.events?.finished();
    if (game) {
      game = recordRound(game, score(round));
      if (result(game)) drawFinal();
      else drawBetween();
    } else drawResults();
  }

  // ---- between rounds, the results and the end ----

  function summary(r: Round): Child[] {
    const list = (words: readonly string[], label: string) =>
      el('div', {}, el('h2', {}, label), words.length ? el('ul', { 'aria-label': label }, ...words.map((w) => el('li', { dir: 'auto' }, w))) : el('p', { class: 'muted' }, 'None'));
    return [
      el('p', { class: 'result-reason' }, r.ended === 'deck' ? MESSAGES.deckDone : MESSAGES.timeUp),
      el('p', { class: 'count-line' }, countLine('Correct', r.correct.length)),
      el('p', { class: 'count-line' }, countLine('Passed', r.passed.length)),
      el('div', { class: 'results-lists' }, list(r.correct, 'Correct words'), list(r.passed, 'Passed words')),
    ];
  }

  function drawResults(): void {
    phase = 'results';
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
      ...(lastRound ? summary(lastRound) : []),
      el('div', { class: 'actions' }, button(MESSAGES.playAgain, startRound, { class: 'primary', 'data-autofocus': true }), button(MESSAGES.newGame, drawSetup), back()),
    );
  }

  function drawBetween(): void {
    if (!game) return;
    phase = 'between';
    const next = upNext(game) ?? 0;
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
      ...(lastRound ? summary(lastRound).slice(0, 3) : []),
      el('h2', { class: 'up-next', dir: 'auto' }, upNextLine(game.teams[next].name)),
      scoreboard(game),
      el('div', { class: 'actions' }, button(MESSAGES.startRound, startRound, { class: 'primary', 'data-autofocus': true }), button(MESSAGES.newGame, drawSetup)),
    );
  }

  function drawFinal(): void {
    if (!game) return;
    phase = 'final';
    const g = game;
    const r = result(g)!;
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
      el('h2', { class: 'winner', dir: 'auto' }, winnerLine(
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
              { class: 'primary', 'data-autofocus': true },
            )
          : null,
        button(
          MESSAGES.playAgainTeams,
          () => {
            game = restart(g);
            lastRound = null;
            drawBetween();
          },
          { class: r.tie ? '' : 'primary', 'data-autofocus': !r.tie },
        ),
        button(MESSAGES.newGame, drawSetup),
        back(),
      ),
    );
  }

  // ---- keys (AC-40) ----

  const onKeyDown = (e: KeyboardEvent) => {
    if (phase !== 'playing') return;
    if (e.ctrlKey || e.metaKey || e.altKey || isTextField(e.target)) return;
    // A remote's "start the slide show" button sends F5, which would reload the page and lose the game (R3.1-7).
    if (e.key === 'F5') {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && keysOpen) {
      act('keys');
      return;
    }
    const a = KEYS[e.key];
    if (!a) return;
    // The key is the page's: no scrolling, and Space does not also press the focused button.
    e.preventDefault();
    if (e.key === ' ') spaceDown = true;
    // A held key repeats its keydown: it acts once (S3-4).
    if (e.repeat) return;
    act(a);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === ' ' && spaceDown) {
      spaceDown = false;
      e.preventDefault();
    }
  };
  const onVisibility = () => {
    // A hidden page pauses the timer, as a phone round does (AC-4); "T" or the button starts it again.
    if (deps.doc.visibilityState === 'hidden' && phase === 'playing' && timer.running) {
      timer.pause();
      say(MESSAGES.paused);
      updateStage();
    }
  };
  const onResize = () => fit();
  node.addEventListener('keydown', ignoreHeldKey, true);
  deps.doc.addEventListener('keydown', onKeyDown, true);
  deps.doc.addEventListener('keyup', onKeyUp, true);
  deps.doc.addEventListener('visibilitychange', onVisibility);
  deps.doc.defaultView?.addEventListener('resize', onResize);

  drawSetup();

  return {
    node,
    mounted() {
      mounted = true;
      fit();
    },
    dispose() {
      stopTick();
      setStage(false);
      sound.close();
      deps.doc.removeEventListener('keydown', onKeyDown, true);
      deps.doc.removeEventListener('keyup', onKeyUp, true);
      deps.doc.removeEventListener('visibilitychange', onVisibility);
      deps.doc.defaultView?.removeEventListener('resize', onResize);
    },
  };
}
