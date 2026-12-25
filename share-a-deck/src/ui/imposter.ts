/**
 * The imposter word game on one phone (`#/<deck>/imposter`, AC-34 to AC-38): the setup (players, imposters, names,
 * what the imposter sees, the discussion timer, sound), the pass-the-phone screens, the talk with its timer, and the
 * reveal. The secret word is in the page only on the screen of a player who pressed "Show my word"; every other
 * screen is drawn without it, and it is never put in the live region.
 */
import { RoundTimer } from '../core/clock';
import type { PlayDeck } from '../core/deck';
import { Dealer, IMPOSTER, checkSetup, imposterClue, maxImposters, parseCount, playerName, type Deal, type ImposterClue } from '../core/imposter';
import { LIMITS } from '../core/limits';
import { MESSAGES, clockLine, impostersLine, passToLine, startsLine, wordWasLine } from '../core/messages';
import type { Rng } from '../core/random';
import { readSettings, writeSettings, type StorageLike } from '../core/settings';
import { createWakeLock, type NavigatorLike } from '../lib/device';
import { createSound, type AudioContextCtor } from '../lib/sound';
import { button, el, ignoreHeldKey, type Child, type RoundEvents, type Screen } from './dom';
import { nameInput } from './name-input';
import { checkbox, fieldId, select } from './setup';

export interface ImposterDeps {
  now: () => number;
  rng: () => Rng;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
  doc: Document;
  storage: () => StorageLike | null;
  audio: () => AudioContextCtor | undefined;
  /** The wake lock's navigator (R3.1-2). */
  nav: NavigatorLike;
  /** The deck page's hash, for "Back to the deck". */
  backHash: string;
  /** Each game's start (the deal) and end (the reveal) (AC-69, AC-75). */
  events?: RoundEvents;
}

type Phase = 'setup' | 'pass' | 'word' | 'hidden' | 'talk' | 'reveal';

const TICK_MS = 250;

export function imposterScreen(deck: PlayDeck, deps: ImposterDeps): Screen {
  const node = el('section', { class: 'imposter' });
  const content = el('div', { class: 'imposter-body' });
  // One polite live region: it says the screen's news, never the secret word (AC-36).
  const announcer = el('div', { class: 'visually-hidden announcer', role: 'status', 'aria-atomic': 'true' });
  node.append(content, announcer);
  const say = (text: string) => announcer.replaceChildren(el('span', {}, text));

  // The setup, kept while the screen is open (names stay in the page only, as teams' names do).
  let playersText = String(IMPOSTER.defaultPlayers);
  let impostersText = String(IMPOSTER.defaultImposters);
  const names: string[] = [];
  let clue: ImposterClue = IMPOSTER.defaultClue;
  let minutes: number = IMPOSTER.defaultMinutes;
  let sound = readSettings(deps.storage).sound;
  const audio = createSound(deps.audio, sound);
  const wake = createWakeLock(deps.nav);

  let phase: Phase = 'setup';
  let dealer: Dealer | null = null;
  let deal: Deal | null = null;
  let players = 0;
  let seat = 0;
  let shownAt = 0;
  let hideTimer: unknown = null;
  let tick: unknown = null;
  let talk = new RoundTimer(0, deps.now);
  let talkPaused = false;
  let pauseTalk: () => void = () => undefined;
  let nameCount: number = IMPOSTER.defaultPlayers;

  const show = (...children: Child[]) => {
    content.replaceChildren(...children.filter((c): c is Node | string => !!c));
    content.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  };
  const nameOf = (i: number) => playerName(names[i] ?? '', i);
  const clearHide = () => {
    if (hideTimer !== null) deps.clearTimeout(hideTimer);
    hideTimer = null;
  };
  const stopTick = () => {
    if (tick !== null) deps.clearInterval(tick);
    tick = null;
  };

  // ---- the setup (AC-34, AC-37) ----

  function drawSetup(message = '', field: 'players' | 'imposters' | null = null): void {
    phase = 'setup';
    clearHide();
    stopTick();
    const playersId = fieldId('players');
    const impostersId = fieldId('imposters');
    const errorId = fieldId('imposter-error');
    const countBox = (id: string, value: string, min: number, max: number, invalid: boolean, onInput: (v: string) => void) => {
      const i = el('input', { id, type: 'number', inputmode: 'numeric', min: String(min), max: String(max), step: '1', value, 'aria-invalid': invalid ? 'true' : undefined, 'aria-describedby': invalid ? errorId : undefined });
      i.value = value;
      i.addEventListener('input', () => onInput(i.value));
      return i;
    };
    const nameFields = el('div', { class: 'player-names' });
    const drawNames = () => {
      // A name box for each player while the count is one the game takes; otherwise the boxes stay as they were.
      const n = parseCount(playersText);
      if (n >= LIMITS.imposterPlayers.min && n <= LIMITS.imposterPlayers.max) nameCount = n;
      const count = nameCount;
      const rows: HTMLElement[] = [];
      for (let i = 0; i < count; i++) {
        const id = fieldId(`player-${i}`);
        rows.push(el('div', { class: 'field' }, el('label', { for: id }, `Player ${i + 1} name`), nameInput({ id, placeholder: `Player ${i + 1}`, value: names[i] ?? '', onChange: (v) => (names[i] = v) })));
      }
      nameFields.replaceChildren(...rows);
    };
    const playersBox = countBox(playersId, playersText, LIMITS.imposterPlayers.min, LIMITS.imposterPlayers.max, field === 'players', (v) => {
      playersText = v;
      drawNames();
    });
    const impostersBox = countBox(impostersId, impostersText, 1, maxImposters(LIMITS.imposterPlayers.max), field === 'imposters', (v) => (impostersText = v));
    drawNames();
    const start = button(MESSAGES.startGame, startGame, { class: 'primary', 'data-autofocus': !field });
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, deck.title),
      el('h2', {}, MESSAGES.imposterTitle),
      el('p', {}, MESSAGES.imposterHelp),
      el('div', { class: 'actions' }, start),
      message ? el('p', { class: 'form-error', id: errorId, role: 'alert' }, message) : null,
      el(
        'fieldset',
        {},
        el('legend', {}, 'Players'),
        el('div', { class: 'field' }, el('label', { for: playersId }, `Players (${LIMITS.imposterPlayers.min} to ${LIMITS.imposterPlayers.max})`), playersBox),
        el('div', { class: 'field' }, el('label', { for: impostersId }, 'Imposters'), impostersBox),
        nameFields,
      ),
      el(
        'fieldset',
        {},
        el('legend', {}, 'Options'),
        select<ImposterClue>('The imposter sees', clue, ['none', 'title', 'hint'], (c) => ({ none: 'Nothing', title: "The deck's title", hint: "The card's clue" })[c], (c) => (clue = c), 'clue'),
        // What "The card's clue" shows on a card without one (Manager's observation 2 on M3).
        el('p', { class: 'muted field-note' }, MESSAGES.clueFallback),
        select('Discussion timer', minutes, IMPOSTER.minutes, (m) => (m === 0 ? 'Off' : `${m} ${m === 1 ? 'minute' : 'minutes'}`), (m) => (minutes = m), 'talk'),
        checkbox(
          'Sound',
          sound,
          (v) => {
            sound = v;
            audio.setOn(v);
            writeSettings(deps.storage, { ...readSettings(deps.storage), sound: v });
          },
          'sound',
        ),
      ),
    );
    if (field) (field === 'players' ? playersBox : impostersBox).focus();
  }

  function startGame(): void {
    const n = parseCount(playersText);
    const k = parseCount(impostersText);
    const check = checkSetup(n, k);
    if (!check.ok) {
      // AC-34: refused in words, and the game does not start.
      drawSetup(check.message, check.field);
      return;
    }
    audio.unlock();
    deps.events?.started();
    players = n;
    dealer ??= new Dealer(deck.cards.length, deps.rng());
    deal = dealer.deal(n, k);
    seat = 0;
    // The last game's reveal leaves the live region (Manager's observation 1 on M3).
    announcer.replaceChildren();
    drawPass();
  }

  // ---- passing the phone (AC-36, AC-38) ----

  /** "Pass to <name>" and "Show my word", and nothing else: the word is not in the page. */
  function drawPass(): void {
    phase = 'pass';
    clearHide();
    shownAt = deps.now();
    const headingId = fieldId('pass-to');
    show(
      el('h1', { class: 'pass-to', id: headingId, tabindex: '-1', dir: 'auto' }, passToLine(nameOf(seat))),
      el('div', { class: 'actions' }, button(MESSAGES.showMyWord, showWord, { class: 'primary big', 'data-autofocus': true, 'aria-describedby': headingId })),
    );
  }

  function showWord(): void {
    // A second tap of "Hide and pass on" lands here: too soon after this screen was drawn, it shows nothing.
    if ((phase === 'pass' || phase === 'hidden') && deps.now() - shownAt < IMPOSTER.showGuardMs) return;
    drawWord();
  }

  function drawWord(): void {
    if (!deal) return;
    phase = 'word';
    const card = deck.cards[deal.card];
    const isImposter = deal.imposters.includes(seat);
    const wordId = fieldId('secret');
    const extra = isImposter ? imposterClue(clue, deck.title, card) : null;
    show(
      el('h1', { class: 'player-name', tabindex: '-1', dir: 'auto' }, nameOf(seat)),
      el(
        'div',
        { class: 'secret', id: wordId },
        isImposter ? null : el('p', { class: 'secret-label' }, MESSAGES.yourWord),
        el('p', { class: 'secret-word', dir: 'auto' }, isImposter ? MESSAGES.youAreImposter : card.t),
        extra ? el('p', { class: 'secret-clue', dir: 'auto' }, `${extra.label}: ${extra.text}`) : null,
      ),
      el('div', { class: 'actions' }, button(MESSAGES.hideAndPass, passOn, { class: 'primary big', 'data-autofocus': true, 'aria-describedby': wordId })),
    );
    armHide();
  }

  /** AC-38: a word on show hides by itself after 15 seconds of no action, and says so. */
  function armHide(): void {
    clearHide();
    hideTimer = deps.setTimeout(() => {
      hideTimer = null;
      if (phase !== 'word') return;
      drawHidden(MESSAGES.autoHidden);
      say(MESSAGES.autoHidden);
    }, IMPOSTER.autoHideMs);
  }

  /** The word hidden again for the same player: show it again, or pass on. */
  function drawHidden(note: string): void {
    phase = 'hidden';
    clearHide();
    shownAt = deps.now();
    show(
      el('h1', { class: 'player-name', tabindex: '-1', dir: 'auto' }, nameOf(seat)),
      el('p', { class: 'notice' }, note),
      el('div', { class: 'actions' }, button(MESSAGES.showMyWord, showWord, { class: 'primary', 'data-autofocus': true }), button(MESSAGES.passOn, passOn)),
    );
  }

  function passOn(): void {
    clearHide();
    // Inside a click: the sound may start here for the timer's end (AC-28's rule).
    audio.unlock();
    seat++;
    if (seat < players) drawPass();
    else drawTalk();
  }

  // ---- the talk and the vote (AC-37) ----

  function drawTalk(): void {
    if (!deal) return;
    phase = 'talk';
    talkPaused = false;
    talk = new RoundTimer(minutes * 60_000, deps.now);
    const time = el('p', { class: 'talk-time' }, minutes ? `Time left: ${clockLine(minutes * 60)}` : MESSAGES.noTimer);
    const vote = el('p', { class: 'vote notice', hidden: true }, MESSAGES.timeToVote);
    const actions = el('div', { class: 'actions' });
    const revealButton = button(MESSAGES.reveal, () => ask(), { class: 'primary', 'data-autofocus': true });
    // "Paused" and its "Resume" sit apart from the row that the reveal's question replaces, so a pause during the
    // question still offers "Resume" (R3.1-5). The row is drawn only while paused (R3.1-1).
    const resumeButton = button(MESSAGES.resume, () => resumeTalk());
    const pausedLine = el('div', { class: 'paused-row', hidden: true }, el('p', { class: 'paused' }, MESSAGES.paused), resumeButton);
    const ask = () => {
      const qId = fieldId('reveal-ask');
      const yes = button(MESSAGES.revealYes, () => drawReveal(), { class: 'primary', 'aria-describedby': qId });
      actions.replaceChildren(
        el('p', { class: 'reveal-ask', id: qId }, MESSAGES.revealAsk),
        yes,
        button(MESSAGES.revealNo, () => {
          actions.replaceChildren(revealButton);
          revealButton.focus();
        }),
      );
      yes.focus();
    };
    actions.append(revealButton);
    const update = () => {
      if (!minutes) return;
      time.textContent = `Time left: ${clockLine(talk.leftSeconds())}`;
    };
    const resumeTalk = () => {
      if (!talkPaused) return;
      talkPaused = false;
      audio.unlock();
      pausedLine.hidden = true;
      talk.start();
      wake.request();
      // Back to the row's first button: "Reveal", or "Yes, show them" when the question is on show.
      actions.querySelector<HTMLElement>('button')?.focus();
    };
    pauseTalk = () => {
      if (!minutes || talkPaused || talk.ended) return;
      talkPaused = true;
      talk.pause();
      wake.release();
      pausedLine.hidden = false;
      say(MESSAGES.paused);
    };
    show(
      el('h1', { tabindex: '-1' }, MESSAGES.talkTitle),
      el('p', { class: 'starts', dir: 'auto' }, startsLine(nameOf(deal.first))),
      time,
      pausedLine,
      vote,
      actions,
    );
    say(startsLine(nameOf(deal.first)));
    if (minutes) {
      talk.start();
      // R3.1-2: nobody touches the phone while the players talk, so the screen is kept on while the timer runs, as a
      // round keeps it (AC-29); the lock is let go at a pause, at the end, at the reveal and on leaving.
      wake.request();
      tick = deps.setInterval(() => {
        if (talk.checkEnd()) {
          stopTick();
          wake.release();
          update();
          vote.hidden = false;
          say(MESSAGES.timeToVote);
          audio.end();
          return;
        }
        update();
      }, TICK_MS);
    }
  }

  function drawReveal(): void {
    if (!deal || !dealer) return;
    phase = 'reveal';
    stopTick();
    wake.release();
    deps.events?.finished();
    const word = deck.cards[deal.card].t;
    const who = deal.imposters.map((i) => nameOf(i));
    show(
      el('h1', { tabindex: '-1', dir: 'auto' }, wordWasLine(word)),
      el('p', { class: 'reveal-imposters', dir: 'auto' }, impostersLine(who)),
      dealer.remaining() === 0 ? el('p', { class: 'notice' }, MESSAGES.deckUsedUp) : null,
      el(
        'div',
        { class: 'actions' },
        button(MESSAGES.playAgain, startGame, { class: 'primary', 'data-autofocus': true }),
        button(MESSAGES.newGame, () => drawSetup()),
        el('a', { href: deps.backHash, class: 'button' }, MESSAGES.backToDeck),
      ),
    );
    // AC-38: said once, when the button is pressed.
    say(`${wordWasLine(word)}. ${impostersLine(who)}.`);
  }

  // Any key or touch on a word on show counts as an action, and gives it 15 seconds more.
  const onActivity = () => {
    if (phase === 'word') armHide();
  };
  node.addEventListener('keydown', ignoreHeldKey, true);
  node.addEventListener('keydown', onActivity);
  node.addEventListener('pointerdown', onActivity);
  // A phone put to sleep with a word on show hides it; the talk's timer pauses as a round does (AC-4).
  const onVisibility = () => {
    if (deps.doc.visibilityState !== 'hidden') {
      // Shown again: a lock the browser let go while hidden is asked for again while the talk still counts down.
      if (phase === 'talk' && minutes && !talkPaused && !talk.ended) wake.request();
      return;
    }
    if (phase === 'word') drawHidden(MESSAGES.wordHidden);
    else if (phase === 'talk') pauseTalk();
  };
  deps.doc.addEventListener('visibilitychange', onVisibility);

  drawSetup();

  return {
    node,
    dispose() {
      clearHide();
      stopTick();
      wake.release();
      audio.close();
      deps.doc.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
