import { brainsView } from './brainsView';
import { h } from './dom';
import { DEFAULT_BUDGET } from '../core/net';
import { HOUSE_BOTS } from '../core/bots';
import { state } from './state';
import { guideView } from './guideView';
import { ladderView } from './ladderView';
import { replayView } from './replayView';
import { trainView } from './trainView';

const TABS = [
  { id: 'train', label: 'Train', make: trainView },
  { id: 'brains', label: 'Brains', make: brainsView },
  { id: 'ladder', label: 'Ladder', make: ladderView },
  { id: 'replay', label: 'Replay', make: replayView },
  { id: 'guide', label: 'Guide', make: guideView },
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
    }
    main.replaceChildren(view);
    buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i].id === tab.id)));
    if (location.hash !== `#${tab.id}`) history.replaceState(null, '', `#${tab.id}`);
  }

  root.replaceChildren(
    h(
      'header',
      { class: 'site-header' },
      h(
        'div',
        { class: 'title-row' },
        h('h1', {}, h('span', { class: 'logo', 'aria-hidden': 'true' }, '●●●●'), ' Tiny Brains League', h('span', { class: 'tagline' }, 'Smallest network that still wins at Connect Four')),
        h('hw-theme-toggle'),
      ),
      introView(),
      h('nav', { role: 'tablist', 'aria-label': 'Sections' }, ...buttons),
    ),
    main,
  );
  const initial = location.hash.slice(1) as TabId;
  show(TABS.some((t) => t.id === initial) ? initial : 'train');
  window.addEventListener('hashchange', () => show(location.hash.slice(1) as TabId));
}

/**
 * A new visitor's first lines (owner, 20 December 2026), above the tabs on every tab: what it is, who it is for,
 * what is inside, how to start, and that there is no sign-in. The details are on about.html.
 */
export function introView(): HTMLElement {
  const samples = state.brains.filter((b) => b.source === 'sample').length;
  return h(
    'section',
    { class: 'intro', 'aria-label': 'Introduction' },
    h(
      'p',
      {},
      h('strong', {}, 'Tiny Brains League'),
      ` is a class assignment for a machine learning course: train the smallest neural network you can to play Connect Four, within a budget of ${DEFAULT_BUDGET.toLocaleString('en-US')} weights, then enter it in a class ladder that weighs its rating against its size. It is for instructors and students, and anyone curious how small a network can still play well.`,
    ),
    h(
      'p',
      {},
      `Inside: ${TABS.length} tabs (${TABS.map((t) => t.label).join(', ')}), ${HOUSE_BOTS.length} house bots to play against and ${samples} sample brains. ` +
        'To start, press Run ladder on the Ladder tab to see the samples play, or pick a preset on Train. No sign-in: everything runs and is saved in this browser.',
    ),
    h('a', { href: 'about.html', class: 'intro-link' }, 'About Tiny Brains League'),
  );
}
