/**
 * The admin panel (`#/admin`, SPEC AC-38; standing requirement 14): the people who signed in to the app and the groups,
 * from `admin_users()` and `admin_groups()`, for a HintWise admin (`platform.admins`). Anyone else sees "Not found",
 * and both functions refuse them. Nothing here shows a player's answers, seeds or attempts.
 */
import { TEXT } from '../core/messages';
import type { AdminGroup, AdminUser, Api } from '../lib/api';
import type { Ctx } from './context';
import { h } from './dom';
import { isRefusal, statusLine } from './parts';

const when = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '');

function table(caption: string, head: string[], rows: string[][]): HTMLElement {
  return h(
    'div',
    { class: 'board-scroll', role: 'region', 'aria-label': caption, tabindex: 0 },
    h(
      'table',
      { class: 'admin' },
      h('caption', {}, caption),
      h('thead', {}, h('tr', {}, ...head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c))))),
    ),
  );
}

export function usersTable(users: readonly AdminUser[]): HTMLElement {
  return table(
    `People (${users.length}), newest first`,
    ['Email', 'Name', 'First seen', 'Last seen', 'Groups run', 'Groups joined'],
    users.map((u) => [u.email ?? '', u.display_name ?? '', when(u.first_seen), when(u.last_seen), String(u.groups_run), String(u.groups_joined)]),
  );
}

export function groupsTable(groups: readonly AdminGroup[]): HTMLElement {
  return table(
    `Groups (${groups.length}), newest first`,
    ['Group', 'Organiser', 'Created', 'Players', 'Puzzles', 'Active days of the last 7', 'Player data deleted'],
    groups.map((g) => [g.name, g.organiser_email ?? '', when(g.created_at), String(g.players), String(g.puzzles), String(g.active_days), g.purged_at ? when(g.purged_at) : 'no']),
  );
}

export async function showAdmin(ctx: Ctx, v: number, a: Api): Promise<void> {
  ctx.show(statusLine(TEXT.loadingAdmin));
  try {
    const [users, groups] = await Promise.all([a.adminUsers(), a.adminGroups()]);
    if (!ctx.live(v)) return;
    if (isRefusal(users) || isRefusal(groups)) {
      ctx.show(h('h2', {}, TEXT.notFound));
      return;
    }
    ctx.show(
      h('h2', {}, 'Admin'),
      h('h3', {}, 'People who signed in'),
      users.users.length === 0 ? h('p', {}, TEXT.noPeople) : usersTable(users.users),
      h('h3', {}, 'Groups'),
      groups.groups.length === 0 ? h('p', {}, TEXT.noGroupsAdmin) : groupsTable(groups.groups),
    );
  } catch {
    if (ctx.live(v)) ctx.show(ctx.retry(TEXT.adminFailed, ctx.render));
  }
}
