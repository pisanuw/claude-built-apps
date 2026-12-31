// "How it works" (`#/how`, AC-21): static text, drawn whole from the page's own script, with no request.
import { HOLES } from '../core/course';
import { h } from './dom';

export const SORTING_NETWORK_ARTICLE = 'https://en.wikipedia.org/wiki/Sorting_network';

/** The wire counts whose par the app's own tests re-check by searching every network (test/course.test.ts). */
export const CHECKED_HERE = 6;

export function renderHow(): HTMLElement {
  const rows = HOLES.map((hole) =>
    h(
      'tr',
      {},
      h('td', {}, String(hole.wires)),
      h('td', {}, String(hole.par)),
      h(
        'td',
        {},
        hole.wires <= CHECKED_HERE ? 'Checked here' : 'Cited',
      ),
    ),
  );
  return h(
    'section',
    { class: 'how' },
    h('h1', {}, 'How it works'),
    h('p', {}, h('a', { href: '#/' }, 'Back to the course')),

    h('h2', {}, 'The rules'),
    h(
      'ul',
      {},
      h('li', {}, 'Each hole is a set of wires, numbered 1 at the top. A list of numbers enters at the left, one number on each wire, and travels to the right.'),
      h('li', {}, 'You add comparators, one at a time, each to the right of the others. Each comparator is a stroke.'),
      h('li', {}, 'The hole is solved when every list comes out sorted: smallest at the top, largest at the bottom.'),
      h('li', {}, 'Par is the fewest comparators that can sort that many wires. Try to solve each hole in par. A hole takes at most 40 comparators, and no hole is locked.'),
    ),

    h('h2', {}, 'What a comparator does'),
    h(
      'p',
      {},
      'A comparator joins two wires. When the two numbers reach it, it compares them and puts the smaller one on the upper wire and the larger one on the lower wire. If they are already in that order, nothing moves. That is all it does: it never looks at any other wire.',
    ),

    h('h2', {}, 'Why 0s and 1s are enough'),
    h(
      'p',
      {},
      'A hole with n wires could be given endless lists of numbers, yet the game checks only the ',
      h('span', {}, '2', h('sup', {}, 'n')),
      ' lists made of 0s and 1s (16 for 4 wires, 256 for 8). That is enough, and here is why.',
    ),
    h(
      'p',
      {},
      'Suppose a network gets some list of numbers wrong: it comes out with a larger number x above a smaller number y. Now write 1 for every number of that list that is at least x, and 0 for every smaller one, and send that list of 0s and 1s through the same network. A comparator does the same with the 0s and 1s as with the numbers they stand for: whenever it swaps two numbers, it swaps their 0s and 1s too, or they are equal and nothing changes. So the 0s and 1s travel exactly as the numbers did, and the list comes out with the 1 of x above the 0 of y. The network gets that list of 0s and 1s wrong as well.',
    ),
    h(
      'p',
      {},
      'Turned around: a network that sorts every list of 0s and 1s sorts every list of numbers. This is called the 0-1 principle, and it is why a solved hole is proven, not just tested.',
    ),

    h('h2', {}, 'Pars'),
    h(
      'table',
      { class: 'pars' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Wires'), h('th', { scope: 'col' }, 'Par'), h('th', { scope: 'col' }, 'Checked here or cited'))),
      h('tbody', {}, ...rows),
    ),
    h(
      'p',
      {},
      'All seven pars are proven results: no network with fewer comparators sorts that many wires. For 2 to 6 wires the app\u2019s own tests check it again, by searching every network; for 7 and 8 wires the proofs are others\u2019 work, cited here and not re-checked.',
    ),
    h('p', {}, 'More about sorting networks: ', h('a', { href: SORTING_NETWORK_ARTICLE }, 'Sorting network (Wikipedia)'), '.'),
  );
}
