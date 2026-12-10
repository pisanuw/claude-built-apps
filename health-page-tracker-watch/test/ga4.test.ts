import { describe, expect, it } from 'vitest';
import type { Profile } from '../src/core/analyze';
import { analyze } from '../src/core/analyze';
import { parseHar, parsePageSource } from '../src/core/capture';
import { vendorForUrl } from '../src/core/vendors';

const NOW = new Date('2026-12-10T12:00:00Z');
const HIPAA: Profile = { practice: 'hipaa', states: [] };

// The Google Analytics 4 snippet as Google gives it ("Install manually").
const GA4_SNIPPET = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-MSC4X7Q2LB"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-MSC4X7Q2LB');
</script>`;

// The Google Tag Manager container snippet as Google gives it (head part and noscript part).
const GTM_SNIPPET = `<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-K8WQ3ZD');</script>
<!-- End Google Tag Manager -->`;
const GTM_NOSCRIPT = `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-K8WQ3ZD"
height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`;

function page(head: string, body = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book an appointment | Maple Street Counseling</title>
${head}
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap">
</head><body>${body}
<div class="calendly-inline-widget" data-url="https://calendly.com/maple-street/intake"></div>
<script src="https://assets.calendly.com/assets/external/widget.js" async></script>
</body></html>`;
}

const URL_BOOK = 'https://maple-street-counseling.example/book-appointment';

function toolsFor(html: string): Map<string, string> {
  const r = analyze(parsePageSource(URL_BOOK, html), HIPAA, {}, NOW);
  return new Map(r.tools.map((t) => [t.key, `${t.name} (${t.level})`]));
}

describe('Google Analytics 4 and Google Tag Manager', () => {
  it('matches the GA4 loader as Google Analytics, a container as Tag Manager', () => {
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/js?id=G-MSC4X7Q2LB')?.id).toBe('google-analytics');
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/js?id=g-msc4x7q2lb&l=dataLayer&cx=c')?.id).toBe('google-analytics');
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/destination?id=G-MSC4X7Q2LB&cx=c')?.id).toBe('google-analytics');
    expect(vendorForUrl('https://www.googletagmanager.com/gtm.js?id=GTM-K8WQ3ZD')?.id).toBe('gtm');
    expect(vendorForUrl('https://www.googletagmanager.com/ns.html?id=GTM-K8WQ3ZD')?.id).toBe('gtm');
    // The same loader for other Google tags stays the Google tag.
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/js?id=AW-123456789')?.id).toBe('gtm');
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/js?id=GT-PJ7VXQ2')?.id).toBe('gtm');
    expect(vendorForUrl('https://www.googletagmanager.com/gtag/js')?.id).toBe('gtm');
    // A G- id on a path that is not a Google tag loader is not GA4.
    expect(vendorForUrl('https://www.googletagmanager.com/gtm.js?id=G-MSC4X7Q2LB')?.id).toBe('gtm');
  });

  it('reports pasted GA4 source as Google Analytics, to review on a booking page (the guide’s example)', () => {
    const tools = toolsFor(page(GA4_SNIPPET + '\n<script>!function(f,b,e,v,n,t,s){t=b.createElement(e);t.src=v}(window,document,\'script\',\'https://connect.facebook.net/en_US/fbevents.js\');fbq(\'init\',\'720011223344\');</script>'));
    expect(tools.get('google-analytics')).toBe('Google Analytics (review)');
    expect(tools.has('gtm')).toBe(false);
    expect(tools.get('meta-pixel')).toMatch(/review/);
    expect(tools.get('calendly')).toMatch(/review/);
    expect(tools.get('google-fonts')).toMatch(/check/);
  });

  it('keeps both when a page has a GTM container and a GA4 tag', () => {
    const tools = toolsFor(page(GTM_SNIPPET + '\n' + GA4_SNIPPET, GTM_NOSCRIPT));
    expect(tools.get('google-analytics')).toBe('Google Analytics (review)');
    expect(tools.get('gtm')).toBe('Google Tag Manager / Google tag (check)');
  });

  it('reports a GTM container alone as Tag Manager only (GA4 inside it is not in page source)', () => {
    const tools = toolsFor(page(GTM_SNIPPET, GTM_NOSCRIPT));
    expect(tools.get('gtm')).toBe('Google Tag Manager / Google tag (check)');
    expect(tools.has('google-analytics')).toBe(false);
  });

  it('finds GA4 from gtag(\'config\', \'G-…\') behind a combined Google tag or an Ads tag', () => {
    const combined = `<script async src="https://www.googletagmanager.com/gtag/js?id=GT-PJ7VXQ2"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","GT-PJ7VXQ2");gtag("config", "G-MSC4X7Q2LB", { send_page_view: true });</script>`;
    let tools = toolsFor(page(combined));
    expect(tools.get('google-analytics')).toBe('Google Analytics (review)');
    expect(tools.get('gtm')).toBe('Google Tag Manager / Google tag (check)');
    const ads = `<script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>
<script>function gtag(){dataLayer.push(arguments);} gtag('config','AW-123456789'); gtag('config','G-MSC4X7Q2LB');</script>`;
    tools = toolsFor(page(ads));
    expect(tools.has('google-analytics')).toBe(true);
    expect(tools.has('gtm')).toBe(true);
  });

  it('does not take an Ads or Tag Manager id in gtag(\'config\') for GA4', () => {
    const ads = `<script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>
<script>gtag('config', 'AW-123456789'); gtag('config', 'GTM-K8WQ3ZD');</script>`;
    const tools = toolsFor(page(ads));
    expect(tools.has('google-analytics')).toBe(false);
    expect(tools.get('gtm')).toMatch(/Google Tag Manager/);
  });

  it('lists one request per GA4 id and loader, not one per mention', () => {
    const c = parsePageSource(URL_BOOK, page(GA4_SNIPPET + GA4_SNIPPET));
    const gtag = c.pages[0].requests.filter((r) => r.host === 'www.googletagmanager.com');
    expect(gtag.map((r) => r.url)).toEqual(['https://www.googletagmanager.com/gtag/js?id=G-MSC4X7Q2LB']);
  });

  it('folds a recording\'s GA4 loader and its hits into one Google Analytics finding', () => {
    const har = JSON.stringify({
      log: {
        pages: [{ id: 'p1', title: URL_BOOK }],
        entries: [
          { pageref: 'p1', startedDateTime: '2026-12-10T10:00:00.000Z', request: { method: 'GET', url: URL_BOOK, headers: [] }, response: { content: { mimeType: 'text/html' } }, _resourceType: 'document' },
          { pageref: 'p1', startedDateTime: '2026-12-10T10:00:01.000Z', request: { method: 'GET', url: 'https://www.googletagmanager.com/gtag/js?id=G-MSC4X7Q2LB', headers: [] }, response: { content: { mimeType: 'application/javascript' } }, _resourceType: 'script' },
          { pageref: 'p1', startedDateTime: '2026-12-10T10:00:02.000Z', request: { method: 'POST', url: `https://region1.google-analytics.com/g/collect?v=2&tid=G-MSC4X7Q2LB&dl=${encodeURIComponent(URL_BOOK)}&en=page_view`, headers: [] }, response: { content: { mimeType: 'text/plain' } }, _resourceType: 'ping' },
          { pageref: 'p1', startedDateTime: '2026-12-10T10:00:03.000Z', request: { method: 'GET', url: 'https://www.googletagmanager.com/gtm.js?id=GTM-K8WQ3ZD', headers: [] }, response: { content: { mimeType: 'application/javascript' } }, _resourceType: 'script' },
        ],
      },
    });
    const r = analyze(parseHar(har), HIPAA, {}, NOW);
    const ga = r.tools.find((t) => t.key === 'google-analytics');
    expect(ga?.hosts).toEqual(['region1.google-analytics.com', 'www.googletagmanager.com']);
    expect(ga?.pages[0].sentPageAddress).toBe(true);
    expect(r.tools.find((t) => t.key === 'gtm')?.hosts).toEqual(['www.googletagmanager.com']);
  });
});
