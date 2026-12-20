// @vitest-environment jsdom
/**
 * AC-50: the privacy page, `#/privacy`, drawn by the page in jsdom, signed out and with no database at all, holds every
 * sentence the criterion names (the list is in test/privacy-must.ts).
 */
import { describe, expect, it } from 'vitest';
import { PRIVACY } from '../src/core/messages';
import { mountApp } from '../src/ui/app';
import { PRIVACY_MUST } from './privacy-must';

describe('AC-50: the privacy page', () => {
  it('the privacy page is drawn at #/privacy, signed out and without a database, with every sentence AC-50 names', () => {
    document.body.innerHTML = '<div id="app"></div>';
    location.hash = '#/privacy';
    const app = mountApp(document.getElementById('app')!, {
      onPerson: () => undefined, // the person is never known: the page does not wait for it
      apiFor: () => {
        throw new Error('no database for the privacy page');
      },
      mountSignIn: null,
    });
    try {
      const text = (document.querySelector('main')?.textContent ?? '').replace(/\s+/g, ' ');
      for (const s of PRIVACY_MUST) expect(text, s).toContain(s);
      expect([...document.querySelectorAll('main h3')].map((h) => h.textContent)).toEqual(PRIVACY.map((p) => p.heading));
      // The link to it below every page, and the privacy page shows it too.
      const link = document.querySelector<HTMLAnchorElement>('nav.page-links a[href="#/privacy"]');
      expect(link?.getAttribute('href')).toBe('#/privacy');
      expect(link?.closest('nav')?.hidden).toBe(false);
    } finally {
      app.destroy();
      location.hash = '';
    }
  });

});
