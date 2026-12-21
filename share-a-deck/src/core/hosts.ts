/**
 * Every host the app loads from or calls (SPEC section 6, "Hosts"). test/hosts.test.ts pins this list to the one
 * printed there, and the Playwright run of AC-20 checks that a visit of every built route asks no other host.
 */
export const APP_ORIGIN = 'https://share-a-deck.hintwise.org';

export const HOSTS: readonly { origin: string; why: string }[] = [
  { origin: APP_ORIGIN, why: 'the page, its scripts, chunks and stylesheets, and the starter decks (same origin)' },
  { origin: 'https://auth.hintwise.org', why: 'Supabase Auth, the Data API, the LLM gateway and the first-party analytics' },
  { origin: 'https://challenges.cloudflare.com', why: 'the Turnstile script, only when the sign-in panel asks for a check' },
  { origin: 'https://*.challenges.cloudflare.com', why: "the Turnstile widget's frame (brunhild.challenges.cloudflare.com)" },
  { origin: 'https://api.anthropic.com', why: 'a deck made with the person’s own key, only after they save it' },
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
