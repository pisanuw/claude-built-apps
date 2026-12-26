/**
 * About (`#/about`, AC-41): what is stored, in the words of SPEC section 6's privacy rows marked M2 (with the outbound
 * site, S2-8), the first services sentence, what is exact and what is simulated, and the paradox's source. It never
 * names game B's rule or odds (S2-6), and says nothing about accounts until milestone 4 (AC-52).
 */
import { el } from './dom';

export const SERVICES_1 = 'Netlify serves this page, Cloudflare handles its address, and visits are counted without cookies in HintWise\'s database at Supabase.';
export const PARADOX_URL = 'https://en.wikipedia.org/wiki/Parrondo%27s_paradox';

export function createAbout(): HTMLElement {
  return el(
    'section',
    { class: 'about', 'aria-labelledby': 'about-heading', hidden: true },
    el('h2', { id: 'about-heading', tabindex: -1 }, 'About Two Losing Games'),
    el('p', {}, 'Two coin games that each lose play chips, and a puzzle: find the pattern of switching between them that makes your chips climb. There is no money and no betting.'),
    el('h3', {}, 'What is exact and what is simulated'),
    el(
      'p',
      {},
      'The drift beside every run is exact: it is worked out from the games\' rules, not from a simulation, so it is the same every time you run that pattern. It is the change in chips to expect per 1,000 turns in the long run.',
    ),
    el(
      'p',
      {},
      'The average and the chart are a simulation: 1,000 players each play 1,000 turns from 100 chips, with seeded luck, so the same pattern and the same luck number always draw the same lines. One run\'s luck can hide a small drift; the exact number cannot.',
    ),
    el('h3', {}, 'What is stored'),
    el(
      'ul',
      { class: 'stored' },
      el(
        'li',
        {},
        el('strong', {}, 'The patterns you tried. '),
        'They are kept in this browser only, until you remove them with "Remove" in the list or clear the browser\'s data. Anyone who uses this browser can see them.',
      ),
      el('li', {}, el('strong', {}, 'Your light or dark choice. '), 'It is kept in this browser until you clear the browser\'s data, and only this browser uses it.'),
      el(
        'li',
        {},
        el('strong', {}, 'Visit counts. '),
        'The page, the site you came from, the kind of device, time on the page, errors, and the name of a site you leave for by a link (its name only). Never a pattern, a name or an email. They are kept in HintWise\'s database (Supabase, US East) with no set end date. They are not tied to you, so they cannot be deleted for one person: the code that marks a visitor changes every day. Only HintWise sees them.',
      ),
    ),
    el('p', {}, 'None of this can be downloaded from the app.'),
    el('p', {}, SERVICES_1),
    el('h3', {}, 'Where the idea comes from'),
    el('p', {}, 'Two games that lose alone and win together are known as ', el('a', { href: PARADOX_URL }, 'Parrondo\'s paradox'), ', after the physicist Juan Parrondo.'),
    el('p', {}, el('a', { href: '#/' }, 'Back to the game')),
  );
}
