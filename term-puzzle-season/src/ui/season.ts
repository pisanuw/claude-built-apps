/**
 * The season page (SPEC section 4, screen 4; AC-23, AC-26): the season's puzzles with their state and times in the
 * group's zone, each player's own state in words, and the AI-use policy. The page's clock (`ctx.now`) only chooses the
 * words; the database's now() decides every answer (AC-13). Under the puzzles, the season's board (AC-31 to AC-33).
 */
import { TEXT } from '../core/messages';
import { phaseOf, puzzleStateText, seasonStateText } from '../core/zones';
import type { Api, SolveRow } from '../lib/api';
import type { Ctx } from './context';
import { h } from './dom';
import { alertLine, backTo, policyBlock, statusLine } from './parts';
import { messageFor } from '../core/messages';
import { boardSection } from './board';

/** "Stage 2 solved", "Stage 1 solved", or nothing: the player's own mark in text, not in colour alone (AC-23). */
export function ownMark(solves: readonly SolveRow[], seasonPuzzleId: string): string | null {
  const stages = solves.filter((s) => s.season_puzzle_id === seasonPuzzleId).map((s) => s.stage);
  if (stages.includes(2)) return 'Stage 2 solved';
  if (stages.includes(1)) return 'Stage 1 solved';
  return null;
}

export async function showSeason(ctx: Ctx, v: number, a: Api, groupId: string, seasonId: string): Promise<void> {
  ctx.show(statusLine(TEXT.loadingSeason));
  try {
    // The group, its seasons and this season's puzzles side by side (AC-54); a stranger gets none of them.
    const [group, seasons, puzzles] = await Promise.all([a.group(groupId), a.seasons(groupId), a.puzzles([seasonId])]);
    const season = group ? seasons.find((s) => s.id === seasonId) : undefined;
    if (!ctx.live(v)) return;
    if (!group || !season) {
      ctx.show(alertLine(messageFor('not_member')), backTo('#/', 'Back to your groups'));
      return;
    }
    const solves = await a.solvesOf(puzzles.map((p) => p.id));
    if (!ctx.live(v)) return;
    const now = ctx.now();
    const organiser = group.user_id === ctx.personId();
    const nodes: Node[] = [
      h('h2', {}, season.name),
      h('p', { class: 'role' }, `A season of ${group.name}.`),
      policyBlock(season),
      h('p', { class: 'season-state' }, seasonStateText(puzzles, group.tz, now)),
    ];
    if (organiser) nodes.push(backTo(`#/g/${group.id}/season/${season.id}/setup`, 'Set up this season'));
    const section = h('section', { 'aria-labelledby': 'season-puzzles-heading' }, h('h3', { id: 'season-puzzles-heading' }, 'Puzzles'));
    if (puzzles.length === 0) section.append(h('p', {}, TEXT.noPuzzlesYet));
    else {
      const list = h('ol', { class: 'puzzles' });
      for (const p of puzzles) {
        const mark = ownMark(solves, p.id);
        const phase = phaseOf(p, now);
        list.append(
          h(
            'li',
            { 'data-phase': phase },
            h('a', { href: `#/g/${group.id}/season/${season.id}/p/${p.position}` }, p.title),
            h('span', { class: 'when' }, ` ${puzzleStateText(p, group.tz, now)}`),
            mark ? h('span', { class: 'mark' }, ` ${mark}`) : null,
          ),
        );
      }
      section.append(list);
    }
    nodes.push(section);
    if (ctx.board) nodes.push(boardSection(ctx, v, a, season.id, ctx.board));
    nodes.push(backTo(`#/g/${group.id}`, `Back to ${group.name}`));
    ctx.show(...nodes);
  } catch {
    if (ctx.live(v)) ctx.show(ctx.retry(TEXT.seasonFailed, ctx.render));
  }
}
