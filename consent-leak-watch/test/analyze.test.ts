import { describe, expect, it } from 'vitest';
import { analyze, consentModeState, cookieExpectations, leakCount, listNames, modeLabel } from '../src/core/analyze';
import { diffReports } from '../src/core/diff';
import { verdict } from '../src/core/report';
import { sampleNoChoice, sampleRejected } from '../src/core/sample';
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

// What Chrome's export without "sensitive data" does (devtools-frontend models/har/Log.ts).
function sanitize(text: string): string {
  const d = JSON.parse(text);
  for (const e of d.log.entries) {
    e.request.cookies = [];
    e.request.headers = (e.request.headers ?? []).filter((x: { name: string }) => !/^(cookie|authorization)$/i.test(x.name));
    e.response.cookies = [];
    e.response.headers = (e.response.headers ?? []).filter((x: { name: string }) => !/^set-cookie$/i.test(x.name));
  }
  return JSON.stringify(d);
}

describe('a recording with no cookies', () => {
  const STRONG = /This recording has no cookies in it at all, yet/;
  const NOTICE = /This file has no cookies in it, so cookie leaks were not checked/;
  const warn = (entries: Parameters<typeof makeHar>[0], mode: 'no-choice' | 'rejected' = 'no-choice') => analyze(parseHar(makeHar(entries)), mode, NOW).warnings.join(' ');
  // A site that sets no cookies and contacts no other site (the hintwise.org case: two pages, nothing third-party).
  const CLEAN_SITE = [
    { url: 'https://s.com/', type: 'document' },
    { url: 'https://s.com/style.css', type: 'stylesheet', mime: 'text/css' },
    { url: 'https://s.com/app.js', type: 'script' },
    { url: 'https://s.com/about/', type: 'document' },
  ];
  const COMPLIANZ = { url: 'https://s.com/wp-content/plugins/complianz-gdpr/cookiebanner/js/complianz.min.js?ver=7.1', type: 'script' };

  it('always says cookies were not checked, and never reads as clean', () => {
    const r = analyze(parseHar(makeHar(CLEAN_SITE)), 'no-choice', NOW);
    expect(r.noCookies).toBe(true);
    expect(r.warnings.join(' ')).toMatch(NOTICE);
    expect(r.warnings.join(' ')).toMatch(/Allow to generate HAR with sensitive data/);
    expect(r.warnings.join(' ')).not.toMatch(STRONG);
    expect(verdict(r)).toMatch(/^No tracker requests found before choosing on the 2 page\(s\) recorded\. Cookies were not checked: the file has none\.$/);
    // Fonts and reCAPTCHA set no cookie the catalog tracks: still the plain notice.
    expect(warn([...CLEAN_SITE, { url: 'https://fonts.googleapis.com/css2?family=Lora' }, { url: 'https://www.google.com/recaptcha/api.js' }])).toMatch(NOTICE);
  });

  it('says nothing of the kind, and reads as clean, when the file has cookies', () => {
    const r = analyze(parseHar(makeHar([{ url: 'https://s.com/', type: 'document', setCookie: ['PHPSESSID=1; path=/'] }, { url: 'https://s.com/a/', type: 'document', cookie: 'PHPSESSID=1' }])), 'no-choice', NOW);
    expect(r.noCookies).toBe(false);
    expect(r.warnings.join(' ')).not.toMatch(/no cookies in it/);
    expect(verdict(r)).toMatch(/^No tracking found before choosing/);
    expect(warn([{ url: 'https://s.com/', type: 'document', harCookies: [{ name: 'PHPSESSID', value: '1' }] }, { url: 'https://connect.facebook.net/x.js' }])).not.toMatch(/no cookies in it/);
  });

  it('gives the stronger warning for a Reject all recording with a recognised banner (RCL.1-2)', () => {
    expect(warn([...CLEAN_SITE, COMPLIANZ], 'rejected')).toMatch(/recorded after Reject all, and Complianz stores that choice in a cookie/);
    // An unrecognised banner may keep the choice elsewhere: the plain notice, beside the "no banner recognised" warning.
    const w = warn(CLEAN_SITE, 'rejected');
    expect(w).toMatch(NOTICE);
    expect(w).not.toMatch(STRONG);
    expect(w).toMatch(/No consent banner was recognised/);
  });

  it('gives it for CookieYes and OneTrust before any click, not for Complianz', () => {
    expect(warn([...CLEAN_SITE, { url: 'https://cdn-cookieyes.com/client_data/abc/script.js' }])).toMatch(/CookieYes banner stores a cookie as soon as it shows/);
    expect(warn([...CLEAN_SITE, { url: 'https://cdn.cookielaw.org/scripttemplates/otSDKStub.js' }])).toMatch(/OneTrust banner stores a cookie/);
    expect(warn([...CLEAN_SITE, COMPLIANZ])).not.toMatch(STRONG);
  });

  it('gives it when a tracker or embed that uses cookies ran, and names it', () => {
    const w = warn([...CLEAN_SITE, { url: 'https://connect.facebook.net/en_US/fbevents.js' }, { url: 'https://www.facebook.com/tr/?id=1&ev=PageView' }]);
    expect(w).toMatch(STRONG);
    expect(w).toMatch(/requests from Meta Pixel \(Facebook \/ Instagram\), which set or read cookies/);
    expect(warn([...CLEAN_SITE, { url: 'https://www.youtube.com/embed/abc', type: 'document' }])).toMatch(/YouTube embed/);
  });

  it('does not count cookieless Consent Mode hits or the youtube-nocookie player', () => {
    for (const url of [
      'https://region1.google-analytics.com/g/collect?v=2&gcs=G100&tid=G-1',
      'https://www.googleadservices.com/pagead/conversion/1/?gcs=G101',
      'https://www.youtube-nocookie.com/embed/abc',
    ]) {
      expect(warn([...CLEAN_SITE, { url }]), url).not.toMatch(STRONG);
    }
    // A loader whose every GA hit was denied is cookieless too.
    expect(warn([...CLEAN_SITE, { url: 'https://www.googletagmanager.com/gtag/js?id=G-1' }, { url: 'https://region1.google-analytics.com/g/collect?v=2&gcs=G100&tid=G-1' }])).not.toMatch(STRONG);
    // The same hits with consent granted, or with no Consent Mode at all, would set cookies.
    expect(warn([...CLEAN_SITE, { url: 'https://region1.google-analytics.com/g/collect?v=2&gcs=G111&tid=G-1' }])).toMatch(/Google Analytics/);
    expect(warn([...CLEAN_SITE, { url: 'https://region1.google-analytics.com/g/collect?v=2&tid=G-1' }])).toMatch(/Google Analytics/);
    expect(warn([...CLEAN_SITE, { url: 'https://www.googleadservices.com/pagead/conversion/1/?gcs=G110' }])).toMatch(/Google Ads/);
  });

  it('counts a Google tag loader or gtag config on any host', () => {
    expect(warn([...CLEAN_SITE, { url: 'https://www.googletagmanager.com/gtm.js?id=GTM-ABC' }])).toMatch(/loads the Google tag/);
    expect(warn([...CLEAN_SITE, { url: 'https://load.ss.s.com/gtag/js?id=G-1' }])).toMatch(/loads the Google tag/);
    expect(warn([{ url: 'https://s.com/', type: 'document', body: '<html><script>gtag("config", "G-ABC123");</script></html>' }])).toMatch(/loads the Google tag/);
    expect(warn([...CLEAN_SITE, { url: 'https://load.ss.s.com/gtag/js' }])).not.toMatch(STRONG);
  });

  it('counts a tracker snippet in the page, and a tracker plugin', () => {
    expect(warn([{ url: 'https://s.com/', type: 'document', body: '<html><script id="tt">ttq.load("C1");</script></html>' }])).toMatch(/the page HTML has the snippet for TikTok Pixel, which sets cookies/);
    expect(warn([...CLEAN_SITE, { url: 'https://s.com/wp-content/plugins/pixelyoursite/dist/scripts/public.js?ver=10.0' }])).toMatch(/loads the plugin PixelYourSite, which adds a tracker that sets cookies/);
    expect(warn([...CLEAN_SITE, { url: 'https://s.com/wp-content/plugins/pixelyoursite/a.js' }, { url: 'https://s.com/wp-content/plugins/klaviyo/b.js' }])).toMatch(/loads the plugins Klaviyo and PixelYourSite, which add trackers that set cookies/);
    expect(warn([...CLEAN_SITE, { url: 'https://s.com/wp-content/plugins/contact-form-7/includes/js/index.js' }])).not.toMatch(STRONG);
  });

  it('counts WooCommerce order attribution by its scripts or its inline settings, unless tracking is held back (RCL.1-2)', () => {
    for (const path of ['sourcebuster/sourcebuster.min.js', 'frontend/order-attribution.min.js', 'frontend/order-attribution.js']) {
      expect(warn([...CLEAN_SITE, { url: `https://s.com/wp-content/plugins/woocommerce/assets/js/${path}?ver=9.4.1` }])).toMatch(/WooCommerce order attribution/);
    }
    expect(warn([...CLEAN_SITE, { url: 'https://s.com/wp-content/plugins/woocommerce/assets/js/frontend/woocommerce.min.js' }])).not.toMatch(STRONG);
    const page = (allow: string) => ({ url: 'https://s.com/', type: 'document', body: `<html><script id="wc-order-attribution-js-extra">var wc_order_attribution = {"params":{"session":30,"prefix":"wc_order_attribution_"${allow}}};</script></html>` });
    const script = { url: 'https://s.com/wp-content/plugins/woocommerce/assets/js/frontend/order-attribution.min.js?ver=9.4.1' };
    expect(warn([page(',"allowTracking":true')])).toMatch(/WooCommerce order attribution is on/);
    expect(warn([page('')])).toMatch(/WooCommerce order attribution is on/);
    // A WP Consent API banner holds attribution back until marketing consent: no reason, even with the script.
    expect(warn([page(',"allowTracking":false'), script])).not.toMatch(STRONG);
  });

  it('lists every reason, and joins names with "and" (RCL.1-3)', () => {
    const many = ['https://connect.facebook.net/x.js', 'https://static.hotjar.com/c/h.js', 'https://www.clarity.ms/tag/1', 'https://analytics.tiktok.com/i18n/pixel/events.js', 'https://bat.bing.com/bat.js'];
    const reasons = cookieExpectations(parseHar(makeHar([...CLEAN_SITE, COMPLIANZ, ...many.map((url) => ({ url })), { url: 'https://connect.facebook.net/y.js' }])), 'rejected');
    expect(reasons[0]).toMatch(/Reject all/);
    expect(reasons[1]).toMatch(/Meta Pixel \(Facebook \/ Instagram\), Hotjar, Microsoft Clarity and 2 more/);
    const three = cookieExpectations(parseHar(makeHar([...CLEAN_SITE, ...many.slice(0, 3).map((url) => ({ url }))])), 'no-choice');
    expect(three[0]).toMatch(/Instagram\), Hotjar and Microsoft Clarity, which/);
    expect(cookieExpectations(parseHar(makeHar([...CLEAN_SITE, { url: many[0] }, { url: many[1] }])), 'no-choice')[0]).toMatch(/Instagram\) and Hotjar,/);
    expect(cookieExpectations(parseHar(makeHar(CLEAN_SITE)), 'no-choice')).toEqual([]);
    expect([listNames([]), listNames(['A']), listNames(['A', 'B']), listNames(['A', 'B', 'C'])]).toEqual(['', 'A', 'A and B', 'A, B and C']);
  });
});

// RCL.1-1: the Reviewer's four shop setups whose leak only the cookies show.
// Each is a full export that shows the leak, then the same file sanitized as
// Chrome does it. No sanitized file may read as clean, and each gets the
// stronger warning.
describe('sanitized exports whose leak only the cookies show (RCL.1-1)', () => {
  const S = 'https://shop.example';
  const homeHtml = (extra: string) => `<!doctype html><html><head><title>Shop</title>${extra}</head><body><h1>Shop</h1></body></html>`;
  const cases: Array<[string, Parameters<typeof makeHar>[0], string, RegExp]> = [
    [
      'WooCommerce attribution behind a JS combiner',
      [
        { url: `${S}/`, type: 'document', body: homeHtml(`<script id="wc-order-attribution-js-extra">var wc_order_attribution = {"params":{"lifetime":1.0e-5,"session":30,"base64":false,"ajaxurl":"https:\\/\\/shop.example\\/wp-admin\\/admin-ajax.php","prefix":"wc_order_attribution_","allowTracking":true},"fields":{"source_type":"current.typ"}};</script><script src="${S}/wp-content/cache/autoptimize/js/autoptimize_1a2b.js"></script>`) },
        { url: `${S}/wp-content/plugins/woocommerce/assets/css/woocommerce.css?ver=9.4.1`, type: 'stylesheet', mime: 'text/css' },
        { url: `${S}/wp-content/cache/autoptimize/js/autoptimize_1a2b.js`, type: 'script' },
        { url: `${S}/product/a/`, type: 'document', cookie: 'sbjs_migrations=1418474375998%3D1; sbjs_current=typ%3Dtypein; sbjs_first=typ%3Dtypein; sbjs_session=pgs%3D1' },
      ],
      'wc-attribution',
      /WooCommerce order attribution is on/,
    ],
    [
      'server-side Google tagging on first-party hosts',
      [
        { url: `${S}/`, type: 'document', body: homeHtml(`<script async src="https://load.ss.shop.example/gtag/js?id=G-ABC123"></script><script>gtag('config','G-ABC123',{server_container_url:'https://ss.shop.example'});</script>`) },
        { url: 'https://load.ss.shop.example/gtag/js?id=G-ABC123', type: 'script' },
        { url: 'https://ss.shop.example/g/collect?v=2&tid=G-ABC123&cid=1.2&en=page_view', type: 'ping', setCookie: ['FPID=abc; Domain=shop.example; Path=/'] },
        { url: `${S}/product/a/`, type: 'document', cookie: '_ga=GA1.1.1.2; _ga_ABC123=GS1.1.1; FPID=abc' },
      ],
      'google-analytics',
      /requests from Google Analytics/,
    ],
    [
      'Site Kit Google tag gateway',
      [
        { url: `${S}/`, type: 'document', body: homeHtml(`<script id="google_gtagjs-js-after">gtag("config", "G-ABC123");</script>`) },
        { url: `${S}/wp-content/plugins/google-site-kit/gtg/measurement.php?id=G-ABC123`, type: 'script' },
        { url: `${S}/wp-content/plugins/google-site-kit/gtg/measurement.php?id=G-ABC123&s=/g/collect&v=2&tid=G-ABC123`, type: 'ping' },
        { url: `${S}/about/`, type: 'document', cookie: '_ga=GA1.1.1.2' },
      ],
      'google-analytics',
      /Google Analytics/,
    ],
    [
      'a tracker plugin sets its cookie from the server while its pixel waits',
      [
        { url: `${S}/`, type: 'document', body: homeHtml(''), setCookie: ['_fbp=fb.1.1.1; Path=/'] },
        { url: `${S}/wp-content/plugins/facebook-for-woocommerce/assets/js/frontend/pixel.js?ver=3.7.6`, type: 'script' },
        { url: `${S}/product/a/`, type: 'document', cookie: '_fbp=fb.1.1.1' },
      ],
      'meta',
      /the plugin Meta for WooCommerce/,
    ],
  ];
  for (const [label, entries, vendorId, reason] of cases) {
    it(label, () => {
      const full = analyze(parseHar(makeHar(entries)), 'no-choice', NOW);
      expect(full.findings.find((f) => f.vendorId === vendorId)?.severity).toBe('leak');
      expect(full.noCookies).toBe(false);
      const stripped = analyze(parseHar(sanitize(makeHar(entries))), 'no-choice', NOW);
      expect(stripped.noCookies).toBe(true);
      const w = stripped.warnings.join(' ');
      expect(w).toMatch(/This recording has no cookies in it at all, yet/);
      expect(w).toMatch(reason);
      expect(verdict(stripped)).not.toMatch(/No tracking found/);
      // The month comparison does not call a cookie-only leak fixed.
      const d = diffReports(full, stripped);
      expect(d.fixedLeaks.map((f) => f.vendorId)).not.toContain(vendorId);
      expect(d.notChecked.map((f) => f.vendorId)).toContain(vendorId);
    });
  }

  it('the app\'s own sample, sanitized: never clean, in both modes and both months', () => {
    for (const text of [sampleNoChoice(true), sampleNoChoice(false)]) {
      const r = analyze(parseHar(sanitize(text)), 'no-choice', NOW);
      expect(r.warnings.join(' ')).toMatch(/no cookies in it/);
      expect(verdict(r)).not.toMatch(/No tracking found/);
    }
    const rej = analyze(parseHar(sanitize(sampleRejected(true))), 'rejected', NOW);
    expect(rej.warnings.join(' ')).toMatch(/no cookies in it at all, yet/);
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
