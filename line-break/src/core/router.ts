/** Hash routes (SPEC section 4). Pure: a hash in, a route out. Each later milestone adds its routes here and to test/screens.test.ts (AC-29). */
import { levelById } from '../levels';

export type Route = { name: 'home' } | { name: 'level'; id: string } | { name: 'about' } | { name: 'notfound' };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  if (path === '/' || path === '') return { name: 'home' };
  if (path === '/about') return { name: 'about' };
  const m = /^\/level\/([a-z0-9-]+)$/.exec(path);
  if (m && levelById(m[1])) return { name: 'level', id: m[1] };
  return { name: 'notfound' };
}

export const hrefOf = (route: Route): string =>
  route.name === 'level' ? `#/level/${route.id}` : route.name === 'about' ? '#/about' : '#/';
