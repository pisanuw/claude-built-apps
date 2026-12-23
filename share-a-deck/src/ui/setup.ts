/**
 * The round's setup (AC-26, AC-27, AC-23, AC-32): the options as native selects and checkboxes, each with a label,
 * the tilt switch, and the teams. A change is handed back at once; the round screen keeps it and writes the settings.
 * The field helpers and the teams fieldset are shared with the classroom screen, the imposter game and the print view.
 */
import { MESSAGES } from '../core/messages';
import { CHOICES, type Settings } from '../core/settings';
import { END_CHOICES, type GameEnd } from '../core/teams';
import { button, el } from './dom';
import { nameInput } from './name-input';

export interface TeamsDraft {
  /** 0 for no teams, else 1 to 6. */
  count: number;
  /** As typed; kept in the page only (AC-33). */
  names: string[];
  end: GameEnd;
}

export const DEFAULT_TEAMS: TeamsDraft = { count: 0, names: [], end: { kind: 'rounds', rounds: 3 } };

export const WORDS = {
  time: (v: number) => `${v} seconds`,
  countdown: (v: number) => (v === 0 ? 'No countdown' : `${v} seconds`),
  passLimit: (v: Settings['passLimit']) => (v === 'unlimited' ? 'Unlimited' : `${v} a round`),
  passCost: (v: number) => (v === 0 ? 'Free' : '1 point each'),
  sensitivity: (v: string) => ({ sensitive: 'Sensitive', normal: 'Normal', firm: 'Firm' })[v] ?? v,
  direction: (v: string) => ({ auto: 'Auto', upright: 'Upright', left: 'Turned left', right: 'Turned right' })[v] ?? v,
  textSize: (v: string) => ({ normal: 'Normal', large: 'Large', huge: 'Huge' })[v] ?? v,
  theme: (v: string) => ({ sunrise: 'Sunrise', ocean: 'Ocean', meadow: 'Meadow', midnight: 'Midnight' })[v] ?? v,
};

let ids = 0;

/** A fresh id for a field, so two screens never share one. */
export const fieldId = (name: string) => `sad-${name}-${++ids}`;

export function select<T extends string | number>(label: string, value: T, options: readonly T[], words: (v: T) => string, onChange: (v: T) => void, name: string): HTMLElement {
  const id = fieldId(name);
  const s = el('select', { id, name });
  for (const o of options) {
    const opt = el('option', { value: String(o) }, words(o));
    if (o === value) opt.selected = true;
    s.append(opt);
  }
  s.addEventListener('change', () => {
    const picked = options.find((o) => String(o) === s.value);
    if (picked !== undefined) onChange(picked);
  });
  return el('div', { class: 'field' }, el('label', { for: id }, label), s);
}

export function checkbox(label: string, checked: boolean, onChange: (v: boolean) => void, name: string): HTMLElement {
  const id = fieldId(name);
  const c = el('input', { type: 'checkbox', id, name });
  c.checked = checked;
  c.addEventListener('change', () => onChange(c.checked));
  return el('div', { class: 'field check' }, c, el('label', { for: id }, label));
}

/**
 * The teams fieldset (AC-32, AC-33): how many teams, their names and how the game ends. The phone's setup and the
 * classroom screen's both use it; every change is handed back as a fresh copy, and names stay in the page.
 */
export function teamsFieldset(initial: TeamsDraft, onChange: (t: TeamsDraft) => void): HTMLElement {
  const teams: TeamsDraft = { ...initial, names: [...initial.names] };
  const emit = () => onChange({ ...teams, names: [...teams.names] });
  const teamFields = el('div', { class: 'team-fields' });
  const drawTeams = () => {
    const rows: HTMLElement[] = [];
    for (let i = 0; i < teams.count; i++) {
      const id = fieldId(`team-${i}`);
      // Cut to 20 characters by code points, as the engine counts them, keeping the caret (R2.1-10, R2.2-1).
      const input = nameInput({
        id,
        placeholder: `Team ${i + 1}`,
        value: teams.names[i] ?? '',
        onChange: (v) => {
          teams.names[i] = v;
          emit();
        },
      });
      rows.push(el('div', { class: 'field' }, el('label', { for: id }, `Team ${i + 1} name`), input));
    }
    if (teams.count) {
      const ends: string[] = [...END_CHOICES.rounds.map((n) => `rounds:${n}`), ...END_CHOICES.score.map((n) => `score:${n}`)];
      const current = teams.end.kind === 'rounds' ? `rounds:${teams.end.rounds}` : `score:${teams.end.target}`;
      rows.push(
        select(
          'Game ends',
          current,
          ends,
          (v) => {
            const [k, n] = v.split(':');
            return k === 'rounds' ? `After ${n} ${n === '1' ? 'round' : 'rounds'} each` : `First to ${n} points`;
          },
          (v) => {
            const [k, n] = v.split(':');
            teams.end = k === 'rounds' ? { kind: 'rounds', rounds: Number(n) } : { kind: 'score', target: Number(n) };
            emit();
          },
          'end',
        ),
      );
    }
    teamFields.replaceChildren(...rows);
  };
  drawTeams();
  return el(
    'fieldset',
    {},
    el('legend', {}, 'Teams'),
    select(
      'Teams',
      teams.count,
      [0, 1, 2, 3, 4, 5, 6],
      (n) => (n === 0 ? 'No teams' : `${n} ${n === 1 ? 'team' : 'teams'}`),
      (n) => {
        teams.count = n;
        drawTeams();
        emit();
      },
      'teams',
    ),
    teamFields,
  );
}

export interface SetupView {
  node: HTMLElement;
  /** Redraws the tilt part: its mode line, its button and its sentence. */
  setTilt(on: boolean, busy: boolean, words: string): void;
}

export interface SetupHandlers {
  settings: Settings;
  teams: TeamsDraft;
  change<K extends keyof Settings>(key: K, value: Settings[K]): void;
  changeTeams(t: TeamsDraft): void;
  toggleTilt(): void;
  start(): void;
}

export function setupView(title: string, h: SetupHandlers): SetupView {
  const s = h.settings;
  const startButton = button(h.teams.count ? MESSAGES.startGame : MESSAGES.startRound, h.start, { class: 'primary', 'data-autofocus': true });

  const modeLine = el('p', { class: 'tilt-mode' }, MESSAGES.buttonsOnly);
  const tiltButton = button(MESSAGES.turnOnTilt, h.toggleTilt, { class: 'tilt-toggle' });
  const tiltWords = el('p', { class: 'tilt-words' });

  const node = el(
    'div',
    { class: 'setup' },
    el('h1', { class: 'round-title', tabindex: '-1' }, title),
    el('p', {}, MESSAGES.roundHelp),
    el('div', { class: 'actions' }, startButton),
    el(
      'fieldset',
      {},
      el('legend', {}, 'The round'),
      select('Round time', s.time, CHOICES.time, WORDS.time, (v) => h.change('time', v), 'time'),
      select('Countdown', s.countdown, CHOICES.countdown, WORDS.countdown, (v) => h.change('countdown', v), 'countdown'),
      select('Passes', s.passLimit, CHOICES.passLimit, WORDS.passLimit, (v) => h.change('passLimit', v), 'passes'),
      select('Pass cost', s.passCost, CHOICES.passCost, WORDS.passCost, (v) => h.change('passCost', v as 0 | 1), 'passcost'),
    ),
    el(
      'fieldset',
      {},
      el('legend', {}, 'Tilt'),
      modeLine,
      el('div', { class: 'actions' }, tiltButton),
      tiltWords,
      select('Tilt sensitivity', s.sensitivity, CHOICES.sensitivity, WORDS.sensitivity, (v) => h.change('sensitivity', v), 'sensitivity'),
      select('Word direction', s.direction, CHOICES.direction, WORDS.direction, (v) => h.change('direction', v), 'direction'),
    ),
    el(
      'fieldset',
      {},
      el('legend', {}, 'Look and sound'),
      select('Text size', s.textSize, CHOICES.textSize, WORDS.textSize, (v) => h.change('textSize', v), 'textsize'),
      select('Card theme', s.theme, CHOICES.theme, WORDS.theme, (v) => h.change('theme', v), 'theme'),
      checkbox('Sound', s.sound, (v) => h.change('sound', v), 'sound'),
      checkbox('Vibration', s.vibration, (v) => h.change('vibration', v), 'vibration'),
      checkbox('Reduce motion', s.motion === 'reduce', (v) => h.change('motion', v ? 'reduce' : 'device'), 'motion'),
    ),
    teamsFieldset(h.teams, (t) => {
      startButton.textContent = t.count ? MESSAGES.startGame : MESSAGES.startRound;
      h.changeTeams(t);
    }),
  );

  return {
    node,
    setTilt(on, busy, words) {
      modeLine.textContent = on ? MESSAGES.tiltAndButtons : MESSAGES.buttonsOnly;
      tiltButton.textContent = on ? MESSAGES.turnOffTilt : MESSAGES.turnOnTilt;
      if (busy) tiltButton.setAttribute('aria-disabled', 'true');
      else tiltButton.removeAttribute('aria-disabled');
      tiltWords.textContent = words;
    },
  };
}
