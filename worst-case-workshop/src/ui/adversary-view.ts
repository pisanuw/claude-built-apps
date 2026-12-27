/**
 * The adversary (`#/adversary`; SPEC section 4, screen 2; AC-24 to AC-27, milestone 3). The sort runs on 20 blank
 * places and McIlroy's adversary answers each comparison, giving out numbers only when the sort compares two blank
 * places (src/core/adversary.ts). The page replays the run one comparison at a time:
 *
 * - "Next comparison" makes one; "Play" makes one every PLAY_INTERVAL ms until "Pause" or the end; "Skip to the end"
 *   makes the rest at once; "Start again" goes back to the blank places.
 * - The sentence for the last comparison is drawn on the page and said in a polite live region. During Play the
 *   drawn sentence follows every comparison but the region speaks only when Play stops: at a pause and at the end.
 * - At the end the places show the adversary's arrangement, each place still blank is marked, and "Use these cards"
 *   takes the arrangement to the workshop as a load.
 *
 * The run is worked out once when the page opens, so every step and the end come from the same comparisons the
 * engine counts; each visit starts from the blank places.
 */
import { CARDS } from '../core/arrangements';
import { adversarySteps } from '../core/adversary';
import { el } from './dom';
import { ADVERSARY, BACK_TO_WORKSHOP, endSaid, lateLine, NAV_MORE, neverGiven, pausedSaid, placeName, stepSaid, unitFor } from './states';

/** Play's pace: 4 comparisons a second (AC-26). */
export const PLAY_INTERVAL = 250;

export interface AdversaryOptions {
  /** "Use these cards": puts the adversary's arrangement in the workshop and goes there. */
  use(cards: number[]): void;
  /** The run reached its end, by any button (AC-40's `adversary_watched`). */
  watched?: () => void;
}

export interface AdversaryView {
  destroy(): void;
}

export function mountAdversary(main: HTMLElement, options: AdversaryOptions): AdversaryView {
  const run = adversarySteps(CARDS);
  /** Comparisons made so far. */
  let done = 0;
  /** The numbers given so far, by place; 0 is blank. */
  const given = new Array<number>(CARDS).fill(0);
  let timer: ReturnType<typeof setInterval> | null = null;

  const count = el('strong', { class: 'count-number' });
  const unit = el('span', { class: 'count-unit' });
  const countLine = el('p', { class: 'count', id: 'adv-count' }, count, ' ', unit);
  // Drawn for the eye; a screen reader hears the same sentence from the live region below, when it is said.
  const shown = el('p', { class: 'adv-step', id: 'adv-step', 'aria-hidden': 'true' });
  const places = Array.from({ length: CARDS }, (_, i) =>
    el(
      'li',
      { class: 'adv-card', 'data-place': String(i + 1) },
      el('span', { class: 'adv-value', 'aria-hidden': 'true' }),
      el('span', { class: 'card-bar', 'aria-hidden': 'true' }),
      el('span', { class: 'adv-place', 'aria-hidden': 'true' }, String(i + 1)),
      el('span', { class: 'visually-hidden adv-name' }),
    ),
  );
  const list = el('ol', { class: 'adv-cards', 'aria-label': ADVERSARY.cardsName }, ...places);
  const nextBtn = el('button', { type: 'button' }, ADVERSARY.next);
  const playBtn = el('button', { type: 'button' }, ADVERSARY.play);
  const skipBtn = el('button', { type: 'button' }, ADVERSARY.skip);
  const againBtn = el('button', { type: 'button' }, ADVERSARY.again);
  const useBtn = el('button', { type: 'button' }, ADVERSARY.use);
  const lateLines = el('div', { class: 'adv-late' });
  const end = el('div', { class: 'adv-end', id: 'adv-end', tabindex: '-1', hidden: true }, lateLines, el('p', { class: 'adv-wrote' }, ADVERSARY.wrote), el('p', {}, useBtn));
  const said = el('p', { class: 'visually-hidden', 'aria-live': 'polite', id: 'adv-said' }, ADVERSARY.start);

  main.replaceChildren(
    el('h2', {}, ADVERSARY.title),
    el('p', { class: 'lede' }, ADVERSARY.intro),
    el('div', { class: 'score' }, countLine),
    shown,
    list,
    el('div', { class: 'actions' }, nextBtn, playBtn, skipBtn, againBtn),
    end,
    said,
    el('nav', { class: 'more', 'aria-label': NAV_MORE }, el('a', { href: '#/' }, BACK_TO_WORKSHOP)),
  );

  const ended = () => done === run.steps.length;
  const lastSentence = () => (done === 0 ? ADVERSARY.start : stepSaid(run.steps[done - 1]));
  /** The lines for the places still blank when the sort ended (at 20 cards, place 19). */
  const lateSentences = () => run.blankAtEnd.map((p) => lateLine(p, run.arrangement[p - 1], CARDS));

  /** One comparison; false when the run is over. */
  function step(): boolean {
    const s = run.steps[done];
    if (!s) return false;
    if (s.given) given[s.given.place - 1] = s.given.number;
    done++;
    return true;
  }

  function draw(): void {
    const over = ended();
    const values = over ? run.arrangement : given;
    const last = done > 0 ? run.steps[done - 1] : null;
    count.textContent = String(done);
    unit.textContent = unitFor(done);
    shown.textContent = lastSentence();
    places.forEach((li, i) => {
      const place = i + 1;
      const v = values[i];
      const compared = last !== null && (last.a === place || last.b === place);
      const late = over && run.blankAtEnd.includes(place);
      li.classList.toggle('blank', v === 0);
      li.classList.toggle('compared', compared);
      li.classList.toggle('late', late);
      li.style.setProperty('--v', String(v));
      (li.children[0] as HTMLElement).textContent = v === 0 ? '?' : String(v);
      (li.children[3] as HTMLElement).textContent = placeName(place, v, compared, late ? neverGiven(v, CARDS) : '');
    });
    playBtn.textContent = timer ? ADVERSARY.pause : ADVERSARY.play;
    lateLines.replaceChildren(...(over ? lateSentences().map((s) => el('p', { class: 'adv-never' }, s)) : []));
    end.hidden = !over;
    // At the end the buttons that step are disabled; one that had the focus hands it to the end's lines, so the focus
    // never falls to the top of the page. Not to "Use these cards": a held Enter would press it too and leave the end
    // unseen (R3.1-1). Tab goes on from the lines to the button.
    const hadFocus = [nextBtn, playBtn, skipBtn].includes(document.activeElement as HTMLButtonElement);
    nextBtn.disabled = playBtn.disabled = skipBtn.disabled = over;
    if (over && hadFocus) end.focus();
  }

  const say = (text: string) => {
    said.textContent = text;
  };
  /** The end's sentence, said once each time the run reaches its end; the end is counted then too (AC-40). */
  const sayEnd = () => {
    options.watched?.();
    return endSaid(run.comparisons, lateSentences());
  };

  function stop(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function tick(): void {
    step();
    if (ended()) {
      stop();
      say(sayEnd());
    }
    draw();
  }

  nextBtn.addEventListener('click', () => {
    stop();
    if (!step()) return;
    say(ended() ? `${lastSentence()} ${sayEnd()}` : lastSentence());
    draw();
  });
  playBtn.addEventListener('click', () => {
    if (timer) {
      stop();
      say(pausedSaid(done, lastSentence()));
    } else if (!ended()) {
      timer = setInterval(tick, PLAY_INTERVAL);
    }
    draw();
  });
  skipBtn.addEventListener('click', () => {
    stop();
    while (step());
    say(sayEnd());
    draw();
  });
  againBtn.addEventListener('click', () => {
    stop();
    done = 0;
    given.fill(0);
    say(ADVERSARY.start);
    draw();
  });
  useBtn.addEventListener('click', () => {
    if (ended()) options.use([...run.arrangement]);
  });

  draw();
  return { destroy: stop };
}
