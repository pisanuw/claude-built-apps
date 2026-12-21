import { LEVELS } from '../core/levels';
import { h } from './dom';
import { instructorView } from './instructorView';
import { machineView } from './machineView';
import { puzzleView } from './puzzleView';

const TABS = [
  { id: 'puzzles', label: 'Puzzles', make: () => puzzleView() },
  { id: 'machine', label: 'The machine', make: machineView },
  { id: 'grading', label: 'Grading', make: instructorView },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function mountApp(root: HTMLElement): void {
  const views = new Map<TabId, HTMLElement>();
  const main = h('main', { id: 'main' });
  const buttons = TABS.map((t) => h('button', { type: 'button', role: 'tab', id: `tab-${t.id}`, 'aria-controls': 'main', onclick: () => show(t.id) }, t.label));
  function show(id: TabId): void {
    const tab = TABS.find((t) => t.id === id) ?? TABS[0];
    let view = views.get(tab.id);
    if (!view) {
      view = tab.make();
      views.set(tab.id, view);
    } else view.dispatchEvent(new CustomEvent('shown'));
    main.replaceChildren(view);
    buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i].id === tab.id)));
    if (location.hash !== `#${tab.id}`) history.replaceState(null, '', `#${tab.id}`);
  }
  root.replaceChildren(
    h(
      'header',
      { class: 'site-header' },
      // The light and dark mode switch at the end of the title's row (platform/src/theme).
      h(
        'div',
        { class: 'title-row' },
        h('h1', {}, h('span', { class: 'chip-logo', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, () => h('i', {}))), h('span', {}, 'GPU Parallel Puzzler'), h('span', { class: 'tagline' }, 'Twelve kernels on a simulated GPU')),
        h('hw-theme-toggle', {}),
      ),
      introView(),
      h('nav', { role: 'tablist', 'aria-label': 'Sections' }, ...buttons),
    ),
    main,
  );
  const initial = location.hash.slice(1) as TabId;
  show(TABS.some((t) => t.id === initial) ? initial : 'puzzles');
  window.addEventListener('hashchange', () => show(location.hash.slice(1) as TabId));
}

/**
 * A new visitor's first lines (owner, 20 December 2026), above the tabs on every tab: what it is, who it is for,
 * what is inside, how to start, and that there is no sign-in. The details are on about.html.
 */
export function introView(): HTMLElement {
  return h(
    'section',
    { class: 'intro', 'aria-label': 'Introduction' },
    h(
      'p',
      {},
      h('strong', {}, 'GPU Parallel Puzzler'),
      ` teaches how a GPU runs code in parallel, in ${LEVELS.length} puzzle levels on a simulated GPU. In each level you fix a small CUDA-style kernel, written in a simple C-like language, pick how many blocks and threads to launch, and press Run kernel to see what the hardware would do: up to 3 stars a level (${LEVELS.length * 3} in all), with hints that point at a line.`,
    ),
    h(
      'p',
      {},
      'It is for students learning parallel programming or GPU architecture, and their instructors, who can collect progress on the Grading tab. Start with level 1 on the Puzzles tab. No sign-in: your progress stays in this browser.',
    ),
    h('a', { href: 'about.html', class: 'intro-link' }, 'About GPU Parallel Puzzler'),
  );
}
