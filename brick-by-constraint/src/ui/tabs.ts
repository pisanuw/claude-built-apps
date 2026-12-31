/**
 * The result's tabs (SPEC section 4, screen 1: "Layers", "3D", "Steps" and
 * "Parts"; D-31 kept the headings one under another until "Steps" arrived).
 * The WAI-ARIA tabs pattern: a `tablist` of `tab` buttons, one tab stop (the
 * selected tab), Left and Right move between tabs and select them, Home and
 * End go to the first and the last; each panel is a `tabpanel` named by its
 * tab and hidden unless selected.
 */
import { el } from './dom';
import { keyIndex } from './keys';

export interface TabSpec<Id extends string> {
  readonly id: Id;
  readonly label: string;
}

export interface Tabs<Id extends string> {
  readonly list: HTMLElement;
  readonly panels: Readonly<Record<Id, HTMLElement>>;
  selected(): Id;
  select(id: Id, focus?: boolean): void;
}

export function mountTabs<Id extends string>(specs: readonly TabSpec<Id>[], label: string, initial: Id, onSelect: (id: Id) => void): Tabs<Id> {
  const list = el('div', { role: 'tablist', 'aria-label': label, class: 'tabs' });
  const buttons = new Map<Id, HTMLButtonElement>();
  const panels = {} as Record<Id, HTMLElement>;
  for (const s of specs) {
    const b = el('button', { type: 'button', role: 'tab', id: `tab-${s.id}`, 'aria-controls': `panel-${s.id}`, class: 'tab', text: s.label });
    const p = el('div', { role: 'tabpanel', id: `panel-${s.id}`, 'aria-labelledby': `tab-${s.id}`, class: 'tab-panel', tabindex: 0 });
    buttons.set(s.id, b);
    panels[s.id] = p;
    list.append(b);
    b.addEventListener('click', () => select(s.id));
  }
  let current = initial;
  function select(id: Id, focus = false): void {
    current = id;
    for (const [k, b] of buttons) {
      const on = k === id;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      panels[k].hidden = !on;
    }
    if (focus) buttons.get(id)?.focus();
    onSelect(id);
  }
  list.addEventListener('keydown', (e) => {
    const ids = specs.map((s) => s.id);
    const at = ids.indexOf(current);
    const move = keyIndex('tabsMove', e.key);
    const end = keyIndex('tabsEnds', e.key);
    const to = move === 1 ? (at + 1) % ids.length : move === 0 ? (at + ids.length - 1) % ids.length : end === 0 ? 0 : end === 1 ? ids.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    select(ids[to], true);
  });
  // The first selection draws nothing yet: the caller fills the panels.
  for (const [k, b] of buttons) {
    const on = k === initial;
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
    panels[k].hidden = !on;
  }
  return { list, panels, selected: () => current, select };
}
