/** The teams' scoreboard table (AC-33, AC-41): team, rounds played, points, and a play-off column once one is played. */
import { MESSAGES } from '../core/messages';
import { hasPlayoff, playoffTotal, totals, type Game } from '../core/teams';
import { el } from './dom';

export function scoreboard(g: Game): HTMLElement {
  const t = totals(g);
  // A play-off's points are their own column: they decide among the tied teams only (R2.1-2).
  const off = hasPlayoff(g);
  return el(
    'table',
    { class: 'scoreboard' },
    el('caption', {}, MESSAGES.scoreboard),
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Team'), el('th', { scope: 'col' }, 'Rounds'), el('th', { scope: 'col' }, 'Points'), off ? el('th', { scope: 'col' }, MESSAGES.playoff) : null)),
    el(
      'tbody',
      {},
      ...g.teams.map((team, i) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row', dir: 'auto' }, team.name),
          el('td', {}, String(team.rounds.length)),
          el('td', {}, String(t[i])),
          off ? el('td', {}, team.playoffRounds.length ? String(playoffTotal(team)) : '-') : null,
        ),
      ),
    ),
  );
}
