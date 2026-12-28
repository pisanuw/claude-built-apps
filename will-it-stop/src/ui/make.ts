/**
 * The form of "Make your own" (SPEC AC-34): lists that offer only section 2's words and ranges. Each change builds a
 * new program, `fixProgram` keeps it valid, and the caller draws the form again with the focus back on the control
 * that changed (each control has a fixed id). A line's second action lists only the jars its first action leaves free.
 */
import { ACTION_OPS, CONDITION_OPS, NEW_LINE, STARTS, actionKs, conditionKs, fixProgram, jarsOf, opsFor, secondAction, withActionOp, withConditionOp, withJars, type ActionOp, type ConditionOp } from '../core/make';
import { changedJars, type Action, type Condition, type Jar, type Program } from '../core/program';
import { el } from './dom';

export type Change = (next: Program, focus: string) => void;

const NONE = 'none';

function select(id: string, label: string, options: readonly (readonly [string, string])[], value: string, onchange: (v: string) => void): HTMLSelectElement {
  const s = el('select', { id, 'aria-label': label, class: 'mk-select' }, ...options.map(([v, t]) => el('option', { value: v, selected: v === value }, t))) as HTMLSelectElement;
  s.value = value;
  s.addEventListener('change', () => onchange(s.value));
  return s;
}

const jarOptions = (jars: readonly Jar[]) => jars.map((j) => [j, j] as const);
const numberOptions = (ks: number[]) => ks.map((k) => [String(k), String(k)] as const);

/** "red [is] [0]" and the like: a condition's jar, word and number. */
function conditionControls(prefix: string, label: string, c: Condition, jars: Jar[], set: (c: Condition, focus: string) => void): HTMLElement[] {
  const out: HTMLElement[] = [
    select(`${prefix}-jar`, `${label}: jar`, jarOptions(jars), c.jar, (v) => set({ ...c, jar: v as Jar }, `${prefix}-jar`)),
    select(`${prefix}-op`, `${label}: condition`, CONDITION_OPS, c.op, (v) => set(withConditionOp(c, v as ConditionOp), `${prefix}-op`)),
  ];
  if ('k' in c) out.push(select(`${prefix}-k`, `${label}: number`, numberOptions(conditionKs(c.op)), String(c.k), (v) => set({ ...c, k: Number(v) } as Condition, `${prefix}-k`)));
  // No "or more" after the number: the list's word "is … or more" already holds it (acceptance/m4.md, observation 3).
  return out;
}

/** One action: its word, its number (add, take), its jar, and for a pour the jar it goes into. */
function actionControls(prefix: string, label: string, a: Action, free: Jar[], set: (a: Action, focus: string) => void, withNone: boolean, onNone: () => void): HTMLElement[] {
  const ops: (readonly [string, string])[] = ACTION_OPS.filter(([op]) => opsFor(free).includes(op));
  if (withNone) ops.push([NONE, 'nothing more']);
  const own = a.op === 'pour' ? a.from : a.jar;
  const out: HTMLElement[] = [
    select(`${prefix}-op`, `${label}: action`, ops, a.op, (v) => {
      if (v === NONE) return onNone();
      const into = free.find((j) => j !== own) ?? own;
      set(withActionOp(a, v as ActionOp, into), `${prefix}-op`);
    }),
  ];
  if (a.op === 'add' || a.op === 'take') {
    out.push(select(`${prefix}-k`, `${label}: number`, numberOptions(actionKs(a.op)), String(a.k), (v) => set({ ...a, k: Number(v) }, `${prefix}-k`)));
    out.push(el('span', { class: 'mk-word' }, a.op === 'add' ? 'to' : 'from'));
  }
  if (a.op === 'pour') {
    out.push(select(`${prefix}-jar`, `${label}: jar`, jarOptions(free.filter((j) => j !== a.to)), a.from, (v) => set({ ...a, from: v as Jar }, `${prefix}-jar`)));
    out.push(el('span', { class: 'mk-word' }, 'into'));
    out.push(select(`${prefix}-to`, `${label}: into`, jarOptions(free.filter((j) => j !== a.from)), a.to, (v) => set({ ...a, to: v as Jar }, `${prefix}-to`)));
  } else out.push(select(`${prefix}-jar`, `${label}: jar`, jarOptions(free), a.jar, (v) => set({ ...a, jar: v as Jar }, `${prefix}-jar`)));
  if (a.op === 'triple') out.push(el('span', { class: 'mk-word' }, 'and add 1'));
  return out;
}

/** A line's one or two actions; the second lists only jars the first leaves free, and "nothing more" removes it. */
function actionsControls(prefix: string, label: string, list: Action[], jars: Jar[], set: (list: Action[], focus: string) => void): HTMLElement[] {
  const first = el(
    'div',
    { class: 'mk-action' },
    ...actionControls(`${prefix}-a0`, `${label}, first action`, list[0], jars, (a, f) => set([a, ...list.slice(1)], f), false, () => undefined),
  );
  const used = changedJars(list[0]);
  const free = jars.filter((j) => !used.includes(j));
  if (list.length > 1) {
    const second = el(
      'div',
      { class: 'mk-action' },
      el('span', { class: 'mk-word' }, 'then'),
      ...actionControls(`${prefix}-a1`, `${label}, second action`, list[1], free, (a, f) => set([list[0], a], f), true, () => set([list[0]], `${prefix}-a1-add`)),
    );
    return [first, second];
  }
  const more = secondAction(list, jars);
  if (!more) return [first];
  return [first, el('button', { type: 'button', id: `${prefix}-a1-add`, class: 'mk-small', onclick: () => set([list[0], more], `${prefix}-a1-op`) }, 'Add a second action')];
}

export function makeForm(p: Program, change: Change): HTMLElement {
  const jars = jarsOf(p);
  const set = (next: Program, focus: string) => change(fixProgram(next), focus);
  const form = el('form', { class: 'mk-form', novalidate: true, onsubmit: (e: Event) => e.preventDefault() });

  form.append(
    el(
      'fieldset',
      { class: 'mk-part' },
      el('legend', {}, 'Jars'),
      select('mk-jars', 'Number of jars', [['1', '1 (red)'], ['2', '2 (red, blue)'], ['3', '3 (red, blue, gold)']], String(jars.length), (v) => change(withJars(p, Number(v)), 'mk-jars')),
      ...jars.map((j, i) =>
        // A visible "red starts at" beside each start (acceptance/m4.md, the owner's profile).
        el(
          'label',
          { class: 'mk-start' },
          el('span', { class: 'mk-word' }, `${j} starts at`),
          select(`mk-start-${i}`, `${j} starts at`, numberOptions(STARTS), String(p.start[i]), (v) => set({ ...p, start: p.start.map((s, k) => (k === i ? Number(v) : s)) }, `mk-start-${i}`)),
        ),
      ),
    ),
    el('fieldset', { class: 'mk-part' }, el('legend', {}, 'Stop when'), ...conditionControls('mk-stop', 'Stop when', p.stop, jars, (c, f) => set({ ...p, stop: c }, f))),
  );

  p.lines.forEach((line, i) => {
    const label = `Line ${i + 1}`;
    const setLine = (l: typeof line, f: string) => set({ ...p, lines: p.lines.map((x, k) => (k === i ? l : x)) }, f);
    form.append(
      el(
        'fieldset',
        { class: 'mk-part mk-line' },
        el('legend', {}, `${label}: if`),
        el('div', { class: 'mk-if' }, ...conditionControls(`mk-l${i}`, label, line.if, jars, (c, f) => setLine({ ...line, if: c }, f))),
        ...actionsControls(`mk-l${i}`, label, line.do, jars, (d, f) => setLine({ ...line, do: d }, f)),
        el('button', { type: 'button', id: `mk-l${i}-remove`, class: 'mk-small', onclick: () => set({ ...p, lines: p.lines.filter((_, k) => k !== i) }, p.lines.length > 1 ? `mk-l${Math.max(0, i - 1)}-remove` : 'mk-add-line') }, `Remove line ${i + 1}`),
      ),
    );
  });
  if (p.lines.length < 3)
    form.append(el('button', { type: 'button', id: 'mk-add-line', class: 'mk-small', onclick: () => set({ ...p, lines: [...p.lines, NEW_LINE] }, `mk-l${p.lines.length}-jar`) }, 'Add an "if" line'));
  form.append(el('fieldset', { class: 'mk-part' }, el('legend', {}, 'Otherwise'), ...actionsControls('mk-o', 'Otherwise', p.otherwise, jars, (d, f) => set({ ...p, otherwise: d }, f))));
  return form;
}
