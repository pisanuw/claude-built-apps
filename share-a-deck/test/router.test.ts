/** AC-6: the hash router over the routes of section 4; milestone 1 draws home, the starter deck page and a phone round. */
import { describe, expect, it } from 'vitest';
import { BUILT, builtRoute, parseRoute, routeHash, type Route } from '../src/core/router';

describe('AC-6 the router', () => {
  it('reads every route of section 4, and writes each back to the same hash', () => {
    const cases: [string, Route][] = [
      ['', { name: 'home' }],
      ['#', { name: 'home' }],
      ['#/', { name: 'home' }],
      ['#/starter/animals', { name: 'deck', deck: { kind: 'starter', id: 'animals' } }],
      ['#/starter/animals/phone', { name: 'mode', deck: { kind: 'starter', id: 'animals' }, mode: 'phone' }],
      ['#/starter/animals/screen', { name: 'mode', deck: { kind: 'starter', id: 'animals' }, mode: 'screen' }],
      ['#/mine/00000000-0000-4000-8000-000000000001/print', { name: 'mode', deck: { kind: 'mine', id: '00000000-0000-4000-8000-000000000001' }, mode: 'print' }],
      ['#/d/ember777cake', { name: 'deck', deck: { kind: 'd', id: 'ember777cake' } }],
      ['#/d/ember777cake/imposter', { name: 'mode', deck: { kind: 'd', id: 'ember777cake' }, mode: 'imposter' }],
      ['#/draft', { name: 'deck', deck: { kind: 'draft', id: '' } }],
      ['#/draft/phone', { name: 'mode', deck: { kind: 'draft', id: '' }, mode: 'phone' }],
      ['#/make', { name: 'make' }],
      ['#/edit/new', { name: 'edit', id: 'new' }],
      ['#/edit/00000000-0000-4000-8000-000000000001', { name: 'edit', id: '00000000-0000-4000-8000-000000000001' }],
      ['#/mine', { name: 'mine' }],
      ['#/data', { name: 'data' }],
      ['#/admin', { name: 'admin' }],
      ['#/privacy', { name: 'privacy' }],
    ];
    for (const [hash, route] of cases) {
      expect(parseRoute(hash), hash).toEqual(route);
      if (hash.length > 2) expect(routeHash(route), hash).toBe(hash);
    }
    expect(routeHash({ name: 'home' })).toBe('#/');
    expect(routeHash({ name: 'notFound' })).toBe('#/nowhere');
    expect(parseRoute('#/starter/animals/')).toEqual(parseRoute('#/starter/animals'));
  });

  it('reads every unknown route as not found, and never throws', () => {
    const unknown = [
      '#/nowhere',
      '#/d/!!',
      '#/d/ember777cak',
      '#/d/ember777cake0',
      '#/d/EMBER777CAKE',
      '#/d/ember111cake',
      '#/mine/not-a-uuid',
      '#/starter/Animals',
      '#/starter',
      '#/starter/animals/fly',
      '#/starter/animals/phone/x',
      '#/edit',
      '#/edit/x',
      '#/draft/x',
      '#/draft/phone/x',
      'starter/animals',
      '#starter',
      '#/%',
      '#//',
      `#/${'a'.repeat(5000)}`,
    ];
    for (const h of unknown) expect(parseRoute(h), h).toEqual({ name: 'notFound' });
  });

  it('reads the sign-in service’s answer in the fragment as home, not as "not here" (TR-sad-5)', () => {
    for (const h of ['#error=access_denied&error_code=403&error_description=Denied', 'error=x', '#access_token=a&type=b', '#error_description=x']) {
      expect(parseRoute(h), h).toEqual({ name: 'home' });
    }
    // The nearest forms that are not such an answer stay "not here".
    for (const h of ['#starter', '#=x', '#/error=x', '#1error=x']) expect(parseRoute(h), h).toEqual({ name: 'notFound' });
  });

  it('milestone 6 draws every route of section 4: home, a deck and its four modes (starter, draft, mine and shared), "Make a deck", both editors, My decks, My data, the admin page and the privacy page, and "not here" for the rest', () => {
    expect(BUILT).toEqual({ names: ['home', 'deck', 'mode', 'make', 'edit', 'mine', 'data', 'admin', 'privacy', 'notFound'], kinds: ['starter', 'draft', 'mine', 'd'], modes: ['phone', 'screen', 'imposter', 'print'] });
    expect(builtRoute(parseRoute('#/admin'))).toEqual({ name: 'admin' });
    expect(builtRoute(parseRoute('#/d/ember777cake'))).toEqual({ name: 'deck', deck: { kind: 'd', id: 'ember777cake' } });
    for (const m of ['phone', 'screen', 'imposter', 'print']) expect(builtRoute(parseRoute(`#/d/ember777cake/${m}`))).toEqual({ name: 'mode', deck: { kind: 'd', id: 'ember777cake' }, mode: m });
    const id = '00000000-0000-4000-8000-000000000001';
    expect(builtRoute(parseRoute('#/mine'))).toEqual({ name: 'mine' });
    expect(builtRoute(parseRoute('#/data'))).toEqual({ name: 'data' });
    expect(builtRoute(parseRoute(`#/edit/${id}`))).toEqual({ name: 'edit', id });
    expect(builtRoute(parseRoute(`#/mine/${id}`))).toEqual({ name: 'deck', deck: { kind: 'mine', id } });
    for (const m of ['phone', 'screen', 'imposter', 'print']) expect(builtRoute(parseRoute(`#/mine/${id}/${m}`))).toEqual({ name: 'mode', deck: { kind: 'mine', id }, mode: m });
    expect(builtRoute(parseRoute('#/make'))).toEqual({ name: 'make' });
    expect(builtRoute(parseRoute('#/edit/new'))).toEqual({ name: 'edit', id: 'new' });
    for (const m of ['phone', 'screen', 'imposter', 'print']) {
      expect(builtRoute(parseRoute(`#/starter/animals/${m}`))).toEqual({ name: 'mode', deck: { kind: 'starter', id: 'animals' }, mode: m });
      expect(builtRoute(parseRoute(`#/draft/${m}`))).toEqual({ name: 'mode', deck: { kind: 'draft', id: '' }, mode: m });
    }
    expect(builtRoute(parseRoute('#/starter/animals')).name).toBe('deck');
    expect(builtRoute(parseRoute('#/draft')).name).toBe('deck');
    expect(builtRoute(parseRoute('#/privacy'))).toEqual({ name: 'privacy' });
    for (const h of ['#/d/ember777cak', '#/admin/x']) {
      expect(builtRoute(parseRoute(h)), h).toEqual({ name: 'notFound' });
    }
  });
});
