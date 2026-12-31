/** The home screen (AC-1, AC-14): the name, one sentence, "Play level 1" or "Continue", and the worlds with marks. */
import { MARK_TEXT } from '../core/model';
import { firstUnsolved, standingOf } from '../core/progress';
import { WORLDS } from '../levels';
import type { Ctx } from './app';
import { h } from './dom';

export const TAGLINE = 'Set a paragraph into lines by hand, then see how close you came to the best setting there is.';

export function renderHome(ctx: Ctx): HTMLElement {
  const progress = ctx.progress();
  const next = firstUnsolved(WORLDS, progress);
  const anySolved = WORLDS.some((w) => w.levels.some((l) => standingOf(l, progress.levels[l.id]).kind === 'solved'));
  const cta = anySolved && next
    ? h('a', { class: 'button primary big', href: `#/level/${next.id}` }, 'Continue')
    : h('a', { class: 'button primary big', href: '#/level/w1-01' }, 'Play level 1');

  const worlds = h('ol', { class: 'worlds', 'aria-label': 'Worlds' });
  for (const w of WORLDS) {
    const item = h('li', { class: `world${w.built ? '' : ' coming'}` },
      h('h2', {}, `World ${w.number}: ${w.name}`),
      h('p', { class: 'blurb' }, w.blurb),
    );
    if (!w.built) item.append(h('p', { class: 'soon' }, 'Coming soon'));
    else if (w.number === 4) {
      // World 4 is one screen, the rule's (AC-65), with the device's recorded best when it has one (AC-67).
      const r = ctx.rules.anyRecorded();
      const mine = r && r.hash === ctx.device.hashFor(r.key) ? r : null;
      item.append(
        h('p', {},
          h('a', { class: 'level-link rules-link', href: '#/rules' },
            h('span', { class: 'what' }, h('span', { class: 'title' }, 'Write the rule'), h('span', { class: 'by' }, 'Ten paragraphs, one program')),
            mine
              ? h('span', { class: `mark mark-${mine.optimal ? 'optimal' : 'set'}` }, h('span', { class: 'mark-icon', 'aria-hidden': 'true' }, mine.optimal ? '★' : '●'), ` ${mine.optimal ? 'Optimal' : 'Submitted'} · best ${mine.total.toLocaleString('en-US')}`)
              : h('span', { class: 'unplayed' }, 'Not submitted yet'),
          ),
        ),
      );
    } else {
      const list = h('ol', { class: 'levels', 'aria-label': `World ${w.number} levels` });
      for (const l of w.levels) {
        const st = standingOf(l, progress.levels[l.id]);
        const status =
          st.kind === 'solved'
            ? h('span', { class: `mark mark-${st.mark}` }, h('span', { class: 'mark-icon', 'aria-hidden': 'true' }, st.mark === 'optimal' ? '★' : st.mark === 'better' ? '▲' : '●'), ` ${MARK_TEXT[st.mark]} · best ${st.total.toLocaleString('en-US')}`)
            : st.kind === 'changed'
              ? h('span', { class: 'changed' }, 'This level has changed')
              : h('span', { class: 'unplayed' }, 'Not set yet');
        list.append(
          h('li', {},
            h('a', { class: 'level-link', href: `#/level/${l.id}` },
              h('span', { class: 'num' }, String(l.number)),
              h('span', { class: 'what' }, h('span', { class: 'title' }, l.title), h('span', { class: 'by' }, l.source.author)),
              status,
            ),
          ),
        );
      }
      item.append(list);
    }
    worlds.append(item);
  }

  return h('section', { class: 'screen home', 'aria-labelledby': 'home-title' },
    h('div', { class: 'hero' },
      h('h1', { id: 'home-title', tabindex: '-1' }, 'Line Break'),
      h('p', { class: 'tagline' }, TAGLINE),
      ctx.unreadable ? h('p', { class: 'note', role: 'status' }, 'Your saved progress could not be read, so the game starts afresh.') : false,
      h('p', {}, cta),
    ),
    worlds,
    h('p', { class: 'small' }, h('a', { href: '#/me' }, 'Your progress and your data'), ' · ', h('a', { href: '#/about' }, 'How the scoring works, credits, and what is stored')),
  );
}
