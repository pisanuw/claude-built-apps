/** Hash routes (SPEC section 4). Pure: a hash in, a route out. Each later milestone adds its routes here and to test/screens.test.ts (AC-29). */
import { levelById } from '../levels';

export type Route =
  | { name: 'home' }
  | { name: 'level'; id: string }
  | { name: 'about' }
  | { name: 'me' }
  | { name: 'admin' }
  | { name: 'rules' }
  | { name: 'teach'; classId?: string }
  | { name: 'class'; code: string }
  | { name: 'notfound' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  if (path === '/' || path === '') return { name: 'home' };
  if (path === '/about') return { name: 'about' };
  if (path === '/me') return { name: 'me' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/rules') return { name: 'rules' };
  if (path === '/teach') return { name: 'teach' };
  // One class's results (AC-71): its id, a uuid.
  const t = /^\/teach\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(path);
  if (t) return { name: 'teach', classId: t[1] };
  // A class link (AC-69): the screen itself says "That class is not here." for a code that is not one.
  const c = /^\/class\/([a-z0-9]{1,16})$/.exec(path);
  if (c) return { name: 'class', code: c[1] };
  const m = /^\/level\/([a-z0-9-]+)$/.exec(path);
  if (m && levelById(m[1])) return { name: 'level', id: m[1] };
  return { name: 'notfound' };
}

export const hrefOf = (route: Route): string =>
  route.name === 'level'
    ? `#/level/${route.id}`
    : route.name === 'teach' && route.classId
      ? `#/teach/${route.classId}`
      : route.name === 'class'
        ? `#/class/${route.code}`
        : route.name === 'home' || route.name === 'notfound'
          ? '#/'
          : `#/${route.name}`;
