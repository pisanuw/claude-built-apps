import { describe, expect, it } from 'vitest';
import { analyze, consentModeState, cookieExpectations, leakCount, modeLabel } from '../src/core/analyze';
import { parseHar } from '../src/core/har';
import { makeHar } from './helpers';

const NOW = new Date('2026-11-02T00:00:00Z');

describe('consentModeState', () => {
  it('reads gcs', () => {
    expect(consentModeState('https://x/collect?gcs=G101')).toEqual({ ad: false, analytics: true });
    expect(consentModeState('https://x/collect?gcs=bad')).toBeNull();
    expect(consentModeState('https://x/collect')).toBeNull();
    expect(consentModeState('nope')).toBeNull();
  });
});

describe('the no-cookies warning', () => {
  const NO_COOKIES = /no cookies in it at all/;
  const warn = (entries: Parameters<typeof makeHar>[0], mode: 'no-choice' | 'rejected' = 'no-choice') => analyze(parseHar(makeHar(entries)), mode, NOW).warnings.join(' ');
  // A site that sets no cookies and contacts no other site (the hintwise.org case: two pages, nothing third-party).
  const CLEAN_SITE = [
    { url: 'https://s.com/', type: 'document' },
    { url: 'https://s.com/style.css', type: 'stylesheet', mime: 'text/css' },
    { url: 'https://s.com/app.js', type: 'script' },
    { url: 'https://s.com/about/', type: 'document' },
  ];

  it('is not given for a site that sets no cookies and loads nothing that would', () => {
    expect(warn(CLEAN_SITE)).not.toMatch(NO_COOKIES);
    // Files and loaders whose cookies the catalog does not track are not a reason either.
    expect(warn([...CLEAN_SITE, { url: 'https://fonts.googleapis.com/css2?family=Lora' }, { url: 'https://www.googletagmanager.com/gtag/js?id=G-1' }])).not.toMatch(NO_COOKIES);
  });

  it('is given for a Reject all recording with no cookies (banners store the choice in one)', () => {
    const w = warn(CLEAN_SITE, 'rejected');
    expect(w).toMatch(NO_COOKIES);
    expect(w).toMatch(/recorded after Reject all/);
  });

  it('is given when a tracker or embed that uses cookies ran, and names it', () => {
    const w = warn([...CLEAN_SITE, { url: 'https://connect.facebook.net/en_US/fbevents.js' }, { url: 'https://www.facebook.com/tr/?id=1&ev=PageView' }]);
    expect(w).toMatch(NO_COOKIES);
    expect(w).toMatch(/requests from Meta Pixel \(Facebook \/ Instagram\), which set or read cookies/);
    expect(warn([...CLEAN_SITE, { url: 'https://www.youtube.com/embed/abc', type: 'document' }])).toMatch(/YouTube embed/);
  });

  it('is not given for cookieless Consent Mode hits or the youtube-nocookie player', () => {
    expect(warn([...CLEAN_SITE, { url: 'https://region1.google-analytics.com/g/collect?v=2&gcs=G100&tid=G-1' }])).not.toMatch(NO_COOKIES);
    expect(warn([...CLEAN_SITE, { url: 'https://www.googleadservices.com/pagead/conversion/1/?gcs=G101' }])).not.toMatch(NO_COOKIES);
    expect(warn([...CLEAN_SITE, { url: 'https://www.youtube-nocookie.com/embed/abc', type: 'document' }])).not.toMatch(NO_COOKIES);
    // The same hits with consent granted, or with no Consent Mode at all, would set cookies.
    expect(warn([...CLEAN_SITE, { url: 'https://region1.google-analytics.com/g/collect?v=2&gcs=G111&tid=G-1' }])).toMatch(/Google Analytics/);
    expect(warn([...CLEAN_SITE, { url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-1' }])).toMatch(/Google Analytics/);
    expect(warn([...CLEAN_SITE, { url: 'https://www.googleadservices.com/pagead/conversion/1/?gcs=G110' }])).toMatch(/Google Ads/);
  });

  it('is given when WooCommerce order attribution loaded', () => {
    for (const path of ['sourcebuster/sourcebuster.min.js', 'frontend/order-attribution.min.js', 'frontend/order-attribution.js']) {
      expect(warn([...CLEAN_SITE, { url: `https://s.com/wp-content/plugins/woocommerce/assets/js/${path}?ver=9.4.1` }])).toMatch(/WooCommerce order attribution/);
    }
    expect(warn([...CLEAN_SITE, { url: 'https://s.com/wp-content/plugins/woocommerce/assets/js/frontend/woocommerce.min.js' }])).not.toMatch(NO_COOKIES);
  });

  it('is not given when the recording has cookies, in headers or in the HAR cookie lists', () => {
    expect(warn([...CLEAN_SITE, { url: 'https://connect.facebook.net/en_US/fbevents.js' }, { url: 'https://s.com/p', cookie: '_fbp=fb.1.1.1' }])).not.toMatch(NO_COOKIES);
    expect(warn([{ url: 'https://s.com/', type: 'document', setCookie: ['PHPSESSID=1; path=/'] }], 'rejected')).not.toMatch(NO_COOKIES);
    expect(warn([{ url: 'https://s.com/', type: 'document', harCookies: [{ name: 'PHPSESSID', value: '1' }] }, { url: 'https://connect.facebook.net/x.js' }])).not.toMatch(NO_COOKIES);
  });

  it('lists every reason, and shortens a long list of services', () => {
    const many = ['https://connect.facebook.net/x.js', 'https://static.hotjar.com/c/h.js', 'https://www.clarity.ms/tag/1', 'https://analytics.tiktok.com/i18n/pixel/events.js', 'https://bat.bing.com/bat.js'];
    const reasons = cookieExpectations(parseHar(makeHar([...CLEAN_SITE, ...many.map((url) => ({ url })), { url: 'https://connect.facebook.net/y.js' }])), 'rejected');
    expect(reasons).toHaveLength(2);
    expect(reasons[1]).toMatch(/Meta Pixel \(Facebook \/ Instagram\), Hotjar, Microsoft Clarity and 2 more/);
    expect(cookieExpectations(parseHar(makeHar([...CLEAN_SITE, { url: many[0] }, { url: many[1] }])), 'no-choice')[0]).toMatch(/Instagram\) and Hotjar,/);
    expect(cookieExpectations(parseHar(makeHar(CLEAN_SITE)), 'no-choice')).toEqual([]);
  });
});

describe('analyze', () => {
  it('treats Consent Mode pings by the granted flags', () => {
    const r = analyze(
      parseHar(
        makeHar([
          { url: 'https://s.com/', type: 'document' },
          { url: 'https://www.google-analytics.com/g/collect?gcs=G111' },
          { url: 'https://www.googleadservices.com/pagead/conversion?gcs=G100' },
        ]),
      ),
      'no-choice',
      NOW,
    );
    const ga = r.findings.find((f) => f.vendorId === 'google-analytics')!;
    expect(ga.severity).toBe('leak');
    expect(ga.evidence[0].note).toMatch(/granted/);
    expect(r.findings.find((f) => f.vendorId === 'google-ads')!.severity).toBe('notice');
    expect(modeLabel('rejected')).toBe('after Reject all');
  });

  it('warns about sanitized, unfresh and unrecognised recordings, and lists unknown cookies', () => {
    const r = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document', cookie: '_ga=1; old=2' }, { url: 'https://s.com/x', cookie: '_ga=1; old=2; newone=3; PHPSESSID=1' }])), 'no-choice', NOW);
    expect(r.preexistingCookies).toEqual(['_ga', 'old']);
    expect(r.unclassifiedCookies).toEqual(['newone']);
    expect(leakCount(r)).toBe(0);
    expect(r.warnings.join(' ')).toMatch(/not a fresh visit/);
    expect(r.warnings.join(' ')).toMatch(/No consent banner/);

    const many = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document', cookie: 'a=1;b=1;c=1;d=1;e=1;f=1;g=1' }])), 'no-choice', NOW);
    expect(many.warnings.join(' ')).toMatch(/…/);

    const s = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document' }])), 'rejected', NOW);
    expect(s.warnings.join(' ')).toMatch(/no cookies in it/);
  });

  it('handles accepted choices and missing reject', () => {
    const accepted = analyze(
      parseHar(
        makeHar([
          { url: 'https://s.com/', type: 'document' },
          { url: 'https://s.com/a', cookie: 'cmplz_marketing=allow; cmplz_statistics=allow' },
          { url: 'https://connect.facebook.net/en_US/fbevents.js' },
        ]),
      ),
      'rejected',
      NOW,
    );
    expect(accepted.warnings.join(' ')).toMatch(/accepted/);
    expect(leakCount(accepted)).toBe(0);

    const custom = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document' }, { url: 'https://s.com/a', cookie: 'cmplz_marketing=allow; cmplz_statistics=deny' }])), 'rejected', NOW);
    expect(custom.warnings.join(' ')).toMatch(/custom choice/);

    const noReject = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document' }, { url: 'https://s.com/wp-content/plugins/complianz-gdpr/a.js', cookie: 'x=1' }])), 'rejected', NOW);
    expect(noReject.warnings.join(' ')).toMatch(/No Reject all choice/);

    const clicked = analyze(
      parseHar(makeHar([{ url: 'https://s.com/', type: 'document' }, { url: 'https://s.com/a', cookie: 'cmplz_marketing=deny; cmplz_statistics=deny' }, { url: 'https://connect.facebook.net/x.js' }])),
      'no-choice',
      NOW,
    );
    expect(clicked.warnings.join(' ')).toMatch(/choice was made during/);
    expect(leakCount(clicked)).toBe(0);
  });

  it('attributes server-set cookies and falls back to unknown', () => {
    const r = analyze(
      parseHar(
        makeHar([
          { url: 'https://s.com/', type: 'document', setCookie: ['_fbp=1'] },
          { url: 'https://s.com/wp-content/plugins/pys/ajax.php', setCookie: ['_ga=1'] },
          { url: 'https://s.com/x', cookie: '_fbp=1; _ga=1; _hjSession=1' },
          { url: 'https://cdn.example/x', setCookie: ['_hjSession=1'] },
        ]),
      ),
      'no-choice',
      NOW,
    );
    const meta = r.findings.find((f) => f.vendorId === 'meta')!;
    expect(meta.attributions[0].kind).toBe('server');
    const ga = r.findings.find((f) => f.vendorId === 'google-analytics')!;
    expect(ga.attributions[0]).toMatchObject({ kind: 'plugin', slug: 'pys' });
    const hj = r.findings.find((f) => f.vendorId === 'hotjar')!;
    expect(hj.evidence[0].setBy).toBe('third-party');
    expect(hj.attributions[0]).toEqual({ kind: 'unknown', evidence: 'no script path recorded' });
    expect(r.findings.map((f) => f.purpose)).toEqual(['marketing', 'analytics', 'analytics']);
  });

  it('copes with a recording with no timestamps', () => {
    const r = analyze(parseHar(JSON.stringify({ log: { entries: [{ request: { url: 'https://s.com/' } }] } })), 'no-choice', NOW);
    expect(r.recordedAt).toBe('');
    expect(r.pages).toEqual([]);
  });
});
