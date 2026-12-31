/**
 * Every host the app loads from or calls (SPEC section 6, "Hosts"). test/hosts.test.ts pins this list to the one
 * printed there, and the Playwright run of AC-33 checks that visiting every built route and solving a level asks no
 * other host.
 */
export const APP_ORIGIN = 'https://line-break.hintwise.org';

export const HOSTS: readonly { origin: string; why: string; from: string }[] = [
  { origin: APP_ORIGIN, why: 'the page, its script, stylesheet and fonts, and /api/answers (same origin)', from: 'M1' },
  { origin: 'https://auth.hintwise.org', why: 'the database, sign-in and the first-party visit counts', from: 'M1' },
  { origin: 'https://challenges.cloudflare.com', why: "the sign-in panel's check (Turnstile), only when it asks for one", from: 'M3' },
  { origin: 'https://*.challenges.cloudflare.com', why: "the check's own frame", from: 'M3' },
];

/** True when `url` is on one of the hosts above (a wildcard matches subdomains, not the bare name). */
export function allowedHost(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  return HOSTS.some(({ origin }) => {
    const host = origin.slice('https://'.length);
    if (host.startsWith('*.')) return u.host.endsWith(host.slice(1)) && u.host.length > host.length - 1;
    return u.host === host;
  });
}
