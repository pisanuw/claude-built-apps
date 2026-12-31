/**
 * The hash router (AC-6). Every route is a hash route (`#/...`), so a share code is never part of the path the
 * server, the analytics beacon or a referrer sees (AC-75). It reads the whole route table of SPEC section 4; the
 * page draws the routes its milestones have built and "That page is not here" for the rest (`BUILT_KINDS`).
 */
import { LIMITS } from './limits';

export type DeckKind = 'starter' | 'mine' | 'd' | 'draft';
export type DeckMode = 'phone' | 'screen' | 'imposter' | 'print';

export interface DeckRef {
  kind: DeckKind;
  /** The starter's id, the saved deck's id or the share code; '' for the draft. */
  id: string;
}

export type Route =
  | { name: 'home' }
  | { name: 'deck'; deck: DeckRef }
  | { name: 'mode'; deck: DeckRef; mode: DeckMode }
  | { name: 'make' }
  | { name: 'edit'; id: string }
  | { name: 'mine' }
  | { name: 'data' }
  | { name: 'admin' }
  | { name: 'privacy' }
  | { name: 'notFound' };

const MODES: readonly DeckMode[] = ['phone', 'screen', 'imposter', 'print'];
const STARTER_ID = /^[a-z0-9-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHARE_CODE = new RegExp(`^[${LIMITS.shareCodeAlphabet}]{${LIMITS.shareCodeLength}}$`);

function deckRef(kind: string, id: string | undefined): DeckRef | null {
  if (kind === 'draft') return id === undefined ? { kind: 'draft', id: '' } : null;
  if (id === undefined) return null;
  if (kind === 'starter' && STARTER_ID.test(id)) return { kind, id };
  if (kind === 'mine' && UUID.test(id)) return { kind, id };
  if (kind === 'd' && SHARE_CODE.test(id)) return { kind, id };
  return null;
}

/** Reads a location hash ('#/starter/animals/phone', '', '#') into a route. Never throws. */
export function parseRoute(hash: string): Route {
  let path = hash.startsWith('#') ? hash.slice(1) : hash;
  if (path === '' || path === '/') return { name: 'home' };
  // The sign-in service's answer in the fragment (`#error=access_denied&...`): home, not "not here" (TR-sad-5).
  if (/^[A-Za-z_]+=/.test(path)) return { name: 'home' };
  if (!path.startsWith('/')) return { name: 'notFound' };
  path = path.slice(1);
  if (path.endsWith('/')) path = path.slice(0, -1);
  const parts = path.split('/');
  const [first, second, third] = parts;
  if (parts.length === 1) {
    if (first === 'make' || first === 'mine' || first === 'data' || first === 'admin' || first === 'privacy') return { name: first };
    if (first === 'draft') return { name: 'deck', deck: { kind: 'draft', id: '' } };
    return { name: 'notFound' };
  }
  if (first === 'edit' && parts.length === 2) {
    if (second === 'new' || UUID.test(second)) return { name: 'edit', id: second };
    return { name: 'notFound' };
  }
  if (first === 'draft') {
    if (parts.length === 2 && (MODES as readonly string[]).includes(second)) return { name: 'mode', deck: { kind: 'draft', id: '' }, mode: second as DeckMode };
    return { name: 'notFound' };
  }
  if (first !== 'starter' && first !== 'mine' && first !== 'd') return { name: 'notFound' };
  const deck = deckRef(first, second);
  if (!deck) return { name: 'notFound' };
  if (parts.length === 2) return { name: 'deck', deck };
  if (parts.length === 3 && (MODES as readonly string[]).includes(third)) return { name: 'mode', deck, mode: third as DeckMode };
  return { name: 'notFound' };
}

/** The hash for a route: the inverse of parseRoute for every route it accepts. */
export function routeHash(r: Route): string {
  const deckPath = (d: DeckRef) => (d.kind === 'draft' ? 'draft' : `${d.kind}/${d.id}`);
  switch (r.name) {
    case 'home':
      return '#/';
    case 'deck':
      return `#/${deckPath(r.deck)}`;
    case 'mode':
      return `#/${deckPath(r.deck)}/${r.mode}`;
    case 'edit':
      return `#/edit/${r.id}`;
    case 'notFound':
      return '#/nowhere';
    default:
      return `#/${r.name}`;
  }
}

/**
 * The routes drawn so far; every other route shows "That page is not here" until its milestone. Milestone 3 added the
 * classroom screen, the imposter game and the print sheet; milestone 4 "Make a deck" (`#/make`), the editor of the
 * unsaved deck (`#/edit/new`) and the draft's routes in every build; milestone 5a "My decks" (`#/mine`), a saved deck
 * (`#/mine/<id>` and its modes), its editor (`#/edit/<id>`) and "My data" (`#/data`); milestone 5b the shared deck
 * (`#/d/<code>` and its modes) and the admin page (`#/admin`); milestone 6 the privacy page (`#/privacy`). Every route
 * of section 4 is built.
 */
export const BUILT: { names: readonly Route['name'][]; kinds: readonly DeckKind[]; modes: readonly DeckMode[] } = {
  names: ['home', 'deck', 'mode', 'make', 'edit', 'mine', 'data', 'admin', 'privacy', 'notFound'],
  kinds: ['starter', 'draft', 'mine', 'd'],
  modes: ['phone', 'screen', 'imposter', 'print'],
};

/** The route as the page draws it: a route of a later milestone is "not here" for now. */
export function builtRoute(r: Route): Route {
  if (!BUILT.names.includes(r.name)) return { name: 'notFound' };
  if ((r.name === 'deck' || r.name === 'mode') && !BUILT.kinds.includes(r.deck.kind)) return { name: 'notFound' };
  if (r.name === 'mode' && !BUILT.modes.includes(r.mode)) return { name: 'notFound' };
  return r;
}
