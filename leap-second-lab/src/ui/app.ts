import { ABOUT, INTRO } from '../about';
import { isAboutHash, renderAbout, renderIntro } from '../aboutPage';
import { benchView } from './benchView';
import { clocksView } from './clocksView';
import { h } from './dom';
import { exercisesView } from './exercisesView';
import { timelineView } from './timelineView';

const TABS = [
  { id: 'timeline', label: 'Timeline', make: timelineView },
  { id: 'clocks', label: 'Step vs smear', make: clocksView },
  { id: 'bench', label: 'Library bench', make: benchView },
  { id: 'exercises', label: 'Exercises', make: exercisesView },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function mountApp(root: HTMLElement): void {
  const views = new Map<TabId, HTMLElement>();
  const main = h('main', { id: 'main' });
  const buttons = TABS.map((t) =>
    h('button', { type: 'button', role: 'tab', id: `tab-${t.id}`, 'aria-controls': 'main', onclick: () => show(t.id) }, t.label),
  );
  // The clock face and tagline are the page's h1 on the tool's tabs; on the About page that page's own heading is
  // the h1, and the clock face becomes a link back to the timeline.
  const title = h('h1', {}, h('span', { class: 'clock-face', 'aria-hidden': 'true' }, '23:59:60'), h('span', { class: 'tagline' }, 'A lab for the second that breaks software'));
  const homeTitle = h('p', { class: 'site-title' }, h('a', { href: '#timeline', 'aria-label': '23:59:60, back to the timeline' }, h('span', { class: 'clock-face' }, '23:59:60')));
  const aboutLink = h('a', { class: 'about-link', href: '#about' }, 'About');
  const intro = renderIntro(document, INTRO);
  let about: HTMLElement | null = null;
  const pageTitle = document.title;

  function showAbout(focus: boolean): void {
    about ??= renderAbout(document, ABOUT);
    main.replaceChildren(about);
    buttons.forEach((b) => b.setAttribute('aria-selected', 'false'));
    if (title.isConnected) title.replaceWith(homeTitle);
    intro.hidden = true;
    aboutLink.setAttribute('aria-current', 'page');
    document.title = ABOUT.title;
    if (focus) about.querySelector<HTMLElement>('h1')?.focus();
  }

  function show(id: TabId): void {
    const tab = TABS.find((t) => t.id === id) ?? TABS[0];
    let view = views.get(tab.id);
    if (!view) {
      view = tab.make();
      views.set(tab.id, view);
    }
    if (homeTitle.isConnected) homeTitle.replaceWith(title);
    intro.hidden = false;
    aboutLink.removeAttribute('aria-current');
    document.title = pageTitle;
    main.replaceChildren(view);
    buttons.forEach((b, i) => b.setAttribute('aria-selected', String(TABS[i].id === tab.id)));
    if (location.hash !== `#${tab.id}`) history.replaceState(null, '', `#${tab.id}`);
  }

  function route(focus: boolean): void {
    if (isAboutHash(location.hash)) showAbout(focus);
    else show(location.hash.slice(1) as TabId);
  }

  root.replaceChildren(
    h(
      'header',
      { class: 'site-header' },
      h('div', { class: 'title-row' }, title, h('hw-theme-toggle')),
      intro,
      // The About link sits beside the tabs, not among them: it is a page of its own, not a tab.
      h('div', { class: 'nav-row' }, h('nav', { role: 'tablist', 'aria-label': 'Sections' }, ...buttons), aboutLink),
    ),
    main,
  );
  route(false);
  window.addEventListener('hashchange', () => route(true));
}
