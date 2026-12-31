import { ABOUT, APP_NAME, INTRO } from '../about';
import { isAboutHash, renderAbout, renderIntro } from '../aboutPage';
import { compareView } from './compareView';
import { h } from './dom';
import { mazeView } from './mazeView';
import { rulesView } from './rulesView';

const TABS = [
  { id: 'maze', label: 'Maze', make: mazeView },
  { id: 'compare', label: 'Greedy vs search', make: compareView },
  { id: 'rules', label: 'The rules', make: rulesView },
] as const;

type TabId = (typeof TABS)[number]['id'];

const logo = () =>
  h('span', { class: 'logo', 'aria-hidden': 'true' }, h('i', { class: 'dot c' }), h('i', { class: 'dot a' }), h('i', { class: 'dot f' }), h('i', { class: 'dot s' }));

export function mountApp(root: HTMLElement): void {
  const views = new Map<TabId, HTMLElement>();
  const main = h('main', { id: 'main' });
  const buttons = TABS.map((t) =>
    h('button', { type: 'button', role: 'tab', id: `tab-${t.id}`, 'aria-controls': 'main', onclick: () => show(t.id) }, t.label),
  );
  // The app's name is the page's h1 on the tool's tabs; on the About page that page's own heading is the h1,
  // and the name becomes a link back to the maze.
  const title = h('h1', {}, logo(), h('span', {}, APP_NAME), h('span', { class: 'tagline' }, 'How four one-line rules make a chase'));
  const homeTitle = h('p', { class: 'site-title' }, h('a', { href: '#maze' }, logo(), h('span', {}, APP_NAME)));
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
    view.dispatchEvent(new CustomEvent('shown'));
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
