/**
 * The analysis: which tracking cookies and requests happened when the visitor
 * had not agreed to them, grouped by vendor, each with its best attribution.
 */
import type { Capture, Request } from './har';
import { isFirstParty } from './har';
import type { Purpose, Vendor } from './catalog';
import { hasKnownCookies, INLINE_SIGNATURES, isNecessaryCookie, VENDORS, vendorForCookie, vendorForUrl } from './catalog';
import type { Attribution, PluginSighting } from './attribution';
import { attributeInline, attributeRequest, attributeUrl, pluginInventory, scriptTags } from './attribution';
import type { CmpInfo } from './cmp';
import { detectCmp } from './cmp';

/** What the owner says the recording shows. */
export type Mode = 'no-choice' | 'rejected';

/** When, relative to the banner click, something happened. */
export type Phase = 'before-choice' | 'after-reject';

export interface Evidence {
  type: 'cookie' | 'request';
  /** Cookie name, or the request URL without its query string. */
  name: string;
  /** Full URL of the first request that showed it. */
  firstUrl: string;
  /** Page (document) that was open at the time. */
  page: string;
  phase: Phase;
  count: number;
  /** For cookies: who set it. */
  setBy?: 'server' | 'script' | 'third-party';
  /** False for things worth knowing that are not a leak on their own (for example a Consent Mode ping sent with consent denied). */
  leak: boolean;
  note?: string;
}

export interface Finding {
  vendorId: string;
  vendor: string;
  purpose: Purpose;
  what: string;
  severity: 'leak' | 'notice';
  evidence: Evidence[];
  attributions: Attribution[];
}

export interface ScanReport {
  app: 'consent-leak-watch';
  version: 1;
  mode: Mode;
  site: string;
  pageTitle: string;
  pages: string[];
  /** Time of the first request in the recording. */
  recordedAt: string;
  analyzedAt: string;
  requestCount: number;
  cmp: CmpInfo;
  findings: Finding[];
  /** First-party cookies we could not classify; listed so nothing is silently dropped. */
  unclassifiedCookies: string[];
  /** Cookies that were already there when the recording started (not counted). */
  preexistingCookies: string[];
  /**
   * True when the file had no cookies at all, so cookie leaks were not
   * checked (absent in checks saved before 2026-12-10).
   */
  noCookies?: boolean;
  plugins: PluginSighting[];
  warnings: string[];
}

function stripQuery(url: string): string {
  const i = url.search(/[?#]/);
  return i === -1 ? url : url.slice(0, i);
}

/** Read Google's Consent Mode "gcs" parameter: G1<ad_storage><analytics_storage>. */
export function consentModeState(url: string): { ad: boolean; analytics: boolean } | null {
  let gcs: string | null = null;
  try {
    gcs = new URL(url).searchParams.get('gcs');
  } catch {
    return null;
  }
  const m = gcs ? /^G1([01-])([01-])/.exec(gcs) : null;
  if (!m) return null;
  return { ad: m[1] === '1', analytics: m[2] === '1' };
}

function requestEvidence(r: Request, vendor: Vendor): Pick<Evidence, 'leak' | 'note'> {
  if (vendor.purpose === 'notice') return { leak: false };
  const cm = consentModeState(r.url);
  if (cm && (vendor.id === 'google-analytics' || vendor.id === 'google-ads')) {
    const granted = vendor.id === 'google-analytics' ? cm.analytics : cm.ad;
    if (!granted) {
      return {
        leak: false,
        note: 'Sent by Google Consent Mode with consent denied: no cookies, but Google still receives a cookieless hit. Whether that is acceptable is a question for your legal adviser.',
      };
    }
    return { leak: true, note: 'Consent Mode says consent was granted, but the visitor had not agreed.' };
  }
  return { leak: true };
}

/** WooCommerce's order attribution scripts, which store the visit's source in sbjs_ cookies. */
const WC_ATTRIBUTION_SCRIPT = /\/wp-content\/plugins\/woocommerce\/assets\/js\/(sourcebuster\/sourcebuster|frontend\/order-attribution)(\.min)?\.js/;

/** The order attribution settings WordPress prints inline (they survive a speed plugin's combining). */
const WC_ATTRIBUTION_PARAMS = /\bwc_order_attribution\s*=/;
const WC_ALLOW_TRACKING = /["']?allowTracking["']?\s*:\s*(true|false)/;

/** A Google tag loader on any host: googletagmanager.com, a server-side container, or Site Kit's tag gateway. */
const GOOGLE_TAG_LOADER = /\/(gtag\/js|gtm\.js)$|\/gtg\/measurement\.php$/;

/** Banners that store a cookie as soon as they show, before any click (measured 2026-12-10). */
const COOKIE_BEFORE_CLICK = new Set(['CookieYes', 'OneTrust']);

/** WordPress plugins whose job is to add a tracker that sets cookies. */
const TRACKER_PLUGINS = new Set([
  'facebook-for-woocommerce',
  'official-facebook-pixel',
  'pixelyoursite',
  'pixelyoursite-pro',
  'google-site-kit',
  'duracelltomi-google-tag-manager',
  'google-analytics-for-wordpress',
  'google-analytics-dashboard-for-wp',
  'woocommerce-google-analytics-integration',
  'google-listings-and-ads',
  'tiktok-for-business',
  'pinterest-for-woocommerce',
  'snapchat-for-woocommerce',
  'leadin',
  'klaviyo',
  'mailchimp-for-woocommerce',
]);

/** Snippets whose cookies are judged by the Google tag rule (Consent Mode) or by the request (youtube-nocookie). */
const INLINE_HANDLED_ELSEWHERE = new Set(['google-analytics', 'google-ads', 'google-tag', 'youtube']);

/** "A", "A and B", "A, B and C", "A, B, C and 2 more". */
export function listNames(names: string[]): string {
  if (names.length > 3) return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The Google Analytics 4 hit in a URL on any host (tid=G-…), with whether Consent Mode denied analytics storage. */
function ga4Hit(url: string): { denied: boolean } | null {
  let tid: string | null = null;
  try {
    tid = new URL(url).searchParams.get('tid');
  } catch {
    return null;
  }
  if (!tid || !/^G-/i.test(tid)) return null;
  const cm = consentModeState(url);
  return { denied: !!cm && !cm.analytics };
}

/**
 * Why this recording should contain cookies. A Chrome export without
 * “sensitive data” removes every Cookie and Set-Cookie header, so a file with
 * no cookies at all is either such an export or a visit to a site that set
 * none. The file is never shown as clean either way (analyze adds a notice);
 * these reasons decide whether the notice is the stronger warning, and are
 * named in it:
 * - a Reject all recording with a recognised banner, which stores the choice
 *   in its own cookie;
 * - a CookieYes or OneTrust banner, which stores a cookie before any click;
 * - a request from a service whose cookies the catalog knows (an ad pixel,
 *   analytics, a video embed), except a Google Consent Mode hit sent with that
 *   consent denied and the youtube-nocookie player; a Google Analytics 4 hit
 *   on any host counts too (server-side tagging, a tag gateway);
 * - a Google tag loader on any host, or gtag('config', …) in the page, unless
 *   every Google Analytics hit in the file was sent with consent denied;
 * - the page HTML's snippet for such a service;
 * - a plugin whose job is to add such a tracker;
 * - WooCommerce order attribution: its inline settings (allowTracking true,
 *   or not given) or its scripts; allowTracking false (a WP Consent API
 *   banner holds it back) is not a reason.
 * Returns the reasons as phrases (empty when nothing points to cookies).
 */
export function cookieExpectations(capture: Capture, mode: Mode, cmp: CmpInfo = detectCmp(capture)): string[] {
  const reasons: string[] = [];
  if (mode === 'rejected' && cmp.name) reasons.push(`you recorded after Reject all, and ${cmp.name} stores that choice in a cookie`);
  else if (COOKIE_BEFORE_CLICK.has(cmp.name)) reasons.push(`the ${cmp.name} banner stores a cookie as soon as it shows, before any click`);

  const services: string[] = [];
  const addService = (name: string) => {
    if (!services.includes(name)) services.push(name);
  };
  let wcScript = false;
  let googleLoader = false;
  let gaHits = 0;
  let gaDenied = 0;
  for (const r of capture.requests) {
    if (WC_ATTRIBUTION_SCRIPT.test(r.url)) wcScript = true;
    const hit = ga4Hit(r.url);
    if (hit) {
      gaHits++;
      if (hit.denied) gaDenied++;
      else addService('Google Analytics');
    }
    try {
      const u = new URL(r.url);
      if (GOOGLE_TAG_LOADER.test(u.pathname) && u.searchParams.get('id')) googleLoader = true;
    } catch {
      /* not a URL */
    }
    const v = vendorForUrl(r.url);
    if (!v || !hasKnownCookies(v.id)) continue;
    if (r.host === 'youtube-nocookie.com' || r.host.endsWith('.youtube-nocookie.com')) continue;
    const cm = consentModeState(r.url);
    if (cm && ((v.id === 'google-analytics' && !cm.analytics) || (v.id === 'google-ads' && !cm.ad))) continue;
    addService(v.name);
  }
  if (services.length) reasons.push(`it has requests from ${listNames(services)}, which set or read cookies when they run`);

  // What the page HTML shows, which a speed plugin's combining does not hide.
  const html = capture.requests.filter((r) => r.resourceType === 'document' && r.body).map((r) => r.body as string);
  const tags = html.flatMap((b) => scriptTags(b));
  const allDenied = gaHits > 0 && gaDenied === gaHits;
  const gtagInline = tags.some((t) => INLINE_SIGNATURES['google-analytics'].test(t.body) || INLINE_SIGNATURES['google-ads'].test(t.body));
  if (!services.includes('Google Analytics') && !allDenied && (googleLoader || gtagInline)) {
    reasons.push('it loads the Google tag (gtag.js, Tag Manager, a server-side container or a tag gateway), which sets Google Analytics or Ads cookies unless Consent Mode denies storage');
  }
  const snippets: string[] = [];
  for (const [id, sig] of Object.entries(INLINE_SIGNATURES)) {
    if (INLINE_HANDLED_ELSEWHERE.has(id) || !hasKnownCookies(id)) continue;
    const name = VENDORS[id].name;
    if (services.includes(name) || snippets.includes(name)) continue;
    if (tags.some((t) => sig.test(t.body))) snippets.push(name);
  }
  if (snippets.length) reasons.push(`the page HTML has the snippet for ${listNames(snippets)}, which sets cookies when it runs`);

  const plugins = pluginInventory(capture).filter((p) => p.kind === 'plugin' && TRACKER_PLUGINS.has(p.slug)).map((p) => p.label);
  if (plugins.length) reasons.push(`it loads ${plugins.length === 1 ? 'the plugin' : 'the plugins'} ${listNames(plugins)}, which ${plugins.length === 1 ? 'adds a tracker that sets' : 'add trackers that set'} cookies`);

  const params = tags.filter((t) => WC_ATTRIBUTION_PARAMS.test(t.body)).map((t) => WC_ALLOW_TRACKING.exec(t.body)?.[1]);
  if (params.some((a) => a === undefined || a === 'true')) {
    reasons.push('WooCommerce order attribution is on (its settings are in the page), and it keeps sbjs_ cookies');
  } else if (params.length === 0 && wcScript) {
    reasons.push('WooCommerce order attribution loaded, which keeps its sbjs_ cookies');
  }
  return reasons;
}

/** How to keep the cookies in a Chrome export. */
export const KEEP_COOKIES =
  'in Chrome DevTools settings (the gear), under Preferences, Network, tick “Allow to generate HAR with sensitive data”, then right-click the request list and choose “Save all as HAR (with sensitive data)”';

const MODE_LABEL: Record<Mode, string> = { 'no-choice': 'before choosing', rejected: 'after Reject all' };

export function modeLabel(mode: Mode): string {
  return MODE_LABEL[mode];
}

/** Analyze one recording. `now` is injectable for tests. */
export function analyze(capture: Capture, mode: Mode, now: Date = new Date()): ScanReport {
  const cmp = detectCmp(capture);
  const warnings: string[] = [];
  const site = capture.siteHost;

  // A file with no cookies is never shown as clean: either the export left
  // them out, or the site set none, and cookie leaks were not checked. When
  // the recording shows something that should have set cookies, say so.
  if (capture.looksSanitized) {
    const expected = cookieExpectations(capture, mode, cmp);
    warnings.push(
      expected.length
        ? `This recording has no cookies in it at all, yet ${expected.join('; and ')}. Chrome leaves cookies out of a HAR file unless you keep the sensitive data: ${KEEP_COOKIES}. Tracker requests below are still checked, but cookie leaks are not.`
        : `This file has no cookies in it, so cookie leaks were not checked, only tracker requests. That is right for a site that sets no cookies. If yours sets any (a cart, a login, analytics), record again with the cookies kept: ${KEEP_COOKIES}.`,
    );
  }
  if (!cmp.name) {
    warnings.push('No consent banner was recognised (Complianz, CookieYes, Cookiebot, OneTrust, Borlabs and Real Cookie Banner are). If your banner is another one, findings are still valid, but the click moment cannot be found.');
  }
  if (mode === 'rejected' && cmp.name) {
    if (cmp.choice === 'accepted' || cmp.choice === 'custom') {
      warnings.push(`${cmp.name}’s cookie says the visitor ${cmp.choice === 'accepted' ? 'accepted' : 'made a custom choice'}, not Reject all. Only what happened before that click is counted.`);
    } else if (cmp.choiceIndex === -1) {
      warnings.push(`No Reject all choice was found in ${cmp.name}’s cookie. Make sure you clicked Reject all and then opened at least one more page while recording.`);
    }
  }
  if (mode === 'no-choice' && cmp.choiceIndex !== -1) {
    warnings.push('A banner choice was made during this recording. Only what happened before the click is counted as “before choosing”.');
  }

  const decidedReject = cmp.choice === 'rejected' && cmp.choiceIndex !== -1;
  const phaseOf = (r: Request): Phase | null => {
    if (cmp.choiceIndex === -1) return mode === 'no-choice' ? 'before-choice' : 'after-reject';
    if (r.index < cmp.choiceIndex) return 'before-choice';
    return decidedReject && mode === 'rejected' ? 'after-reject' : null;
  };

  // Cookies already present on the very first request were set by an earlier visit.
  const firstDoc = capture.requests.find((r) => isFirstParty(r.host, site));
  const preexisting = new Set((firstDoc?.sentCookies ?? []).map((c) => c.name));
  if (preexisting.size) {
    warnings.push(
      `The first request already sent ${preexisting.size} cookie(s) (${[...preexisting].slice(0, 6).join(', ')}${preexisting.size > 6 ? ', …' : ''}), so this was not a fresh visit. Record in a new private window. Those cookies are not counted.`,
    );
  }

  const serverSet = new Map<string, Request>();
  for (const r of capture.requests) for (const c of r.setCookies) if (!serverSet.has(c.name)) serverSet.set(c.name, r);

  const findings = new Map<string, Finding>();
  const evidenceKey = new Map<string, Evidence>();
  const unclassified = new Set<string>();
  let page = capture.pageUrl;

  const add = (vendor: Vendor, ev: Omit<Evidence, 'count'>) => {
    let f = findings.get(vendor.id);
    if (!f) {
      f = { vendorId: vendor.id, vendor: vendor.name, purpose: vendor.purpose, what: vendor.what, severity: 'notice', evidence: [], attributions: [] };
      findings.set(vendor.id, f);
    }
    const key = `${vendor.id}|${ev.type}|${ev.name}|${ev.phase}|${ev.leak}`;
    const existing = evidenceKey.get(key);
    if (existing) {
      existing.count++;
      return;
    }
    const e: Evidence = { ...ev, count: 1 };
    evidenceKey.set(key, e);
    f.evidence.push(e);
    if (e.leak) f.severity = 'leak';
  };

  for (const r of capture.requests) {
    if (r.resourceType === 'document' && isFirstParty(r.host, site)) page = r.url;
    const phase = phaseOf(r);
    if (!phase) continue;

    const v = vendorForUrl(r.url);
    if (v) add(v, { type: 'request', name: stripQuery(r.url), firstUrl: r.url, page, phase, ...requestEvidence(r, v) });

    const names = new Set([...r.sentCookies, ...r.setCookies].map((c) => c.name));
    for (const name of names) {
      if (preexisting.has(name)) continue;
      const cv = vendorForCookie(name);
      if (!cv) {
        if (!isNecessaryCookie(name) && isFirstParty(r.host, site)) unclassified.add(name);
        continue;
      }
      const setter = serverSet.get(name);
      const setBy: Evidence['setBy'] = !setter ? 'script' : isFirstParty(setter.host, site) ? 'server' : 'third-party';
      add(cv, { type: 'cookie', name, firstUrl: (setter && setter.index <= r.index ? setter : r).url, page, phase, setBy, leak: true });
    }
  }

  for (const f of findings.values()) f.attributions = attributeFinding(f, capture, serverSet);

  const order: Record<string, number> = { leak: 0, notice: 1 };
  const purposeOrder: Record<Purpose, number> = { marketing: 0, analytics: 1, embed: 2, notice: 3, necessary: 4 };
  const sorted = [...findings.values()].sort(
    (a, b) => order[a.severity] - order[b.severity] || purposeOrder[a.purpose] - purposeOrder[b.purpose] || a.vendor.localeCompare(b.vendor),
  );

  return {
    app: 'consent-leak-watch',
    version: 1,
    mode,
    site,
    pageTitle: capture.pageTitle,
    pages: capture.pages,
    recordedAt: capture.requests[0]?.started ?? '',
    analyzedAt: now.toISOString(),
    requestCount: capture.requests.length,
    cmp,
    findings: sorted,
    unclassifiedCookies: [...unclassified].sort(),
    preexistingCookies: [...preexisting].sort(),
    noCookies: capture.looksSanitized,
    plugins: pluginInventory(capture),
    warnings,
  };
}

function attributeFinding(f: Finding, capture: Capture, serverSet: Map<string, Request>): Attribution[] {
  const out: Attribution[] = [];
  const push = (a: Attribution) => {
    const key = `${a.kind}|${a.slug ?? a.label ?? ''}`;
    if (!out.some((o) => `${o.kind}|${o.slug ?? o.label ?? ''}` === key)) out.push(a);
  };
  // 1. Requests that belong to this vendor (its script loads and beacons), in any phase.
  for (const r of capture.requests) {
    if (vendorForUrl(r.url)?.id !== f.vendorId) continue;
    const a = attributeRequest(r, capture);
    if (a.kind !== 'unknown') push(a);
  }
  // 2. Cookies set by the shop's own server have no script behind them.
  for (const e of f.evidence) {
    if (e.type !== 'cookie' || e.setBy !== 'server') continue;
    const setter = serverSet.get(e.name);
    const byUrl = setter ? attributeUrl(setter.url) : null;
    push(byUrl && byUrl.kind !== 'optimizer' ? byUrl : { kind: 'server', evidence: `Set-Cookie: ${e.name} from ${setter?.url ?? 'the shop'}` });
  }
  // 3. The snippet in the page HTML and the id WordPress gave it.
  if (!out.some((a) => a.kind === 'plugin' || a.kind === 'theme')) {
    const inline = attributeInline(f.vendorId, capture);
    if (inline) push(inline);
  }
  if (out.length === 0) {
    const firstReq = capture.requests.find((r) => vendorForUrl(r.url)?.id === f.vendorId);
    push({ kind: 'unknown', evidence: firstReq?.initiatorUrls[0] ?? 'no script path recorded' });
  }
  return out;
}

export function leakCount(report: ScanReport): number {
  return report.findings.filter((f) => f.severity === 'leak').length;
}
