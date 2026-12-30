// @vitest-environment jsdom
/**
 * Standing requirement 16 (roles/manager/standing-requirements.md; acceptance/launch.md, "Live check, 2026-12-30"; D-83):
 * where About says what this browser keeps, it names what the stored sign-in holds (the email address, the name and
 * the keys, until "Sign out"), beside the random id that stays after "Sign out" and the 30-day record of code requests.
 * The README says the same. Every item and its lifetime is what the code keeps and sends (review-l1.md RL1.1-1).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mountApp } from '../src/ui/app';
import { fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
const body = () => html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));

async function about(signIn: boolean) {
  document.body.innerHTML = body();
  window.scrollTo = () => undefined;
  const app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), ...(signIn ? { account: fakeAccount().link } : { account: undefined }) });
  await app.route('#/about');
  return document.querySelector('.about') as HTMLElement;
}

/** The words that must be in About's item and the README's line: what is kept, and when each goes (RL1.1-1). */
const KEPT = [
  // Standing requirement 16's three, and when they go.
  'the keys that keep you signed in',
  'your email address',
  'your name',
  // What else the stored sign-in holds.
  "your account's id",
  'how you signed in and its dates',
  "the address of your Google picture and Google's id for you",
  // The one-time PKCE value.
  'a one-time value that checks its answer, until it is used or you sign out',
  // The random id: sent, and kept after "Sign out".
  'a random id for this browser, sent with each request for a code and each code you type',
  'it stays after "Sign out", until you clear the browser\'s data',
  // The code-request time goes at the next sign-in, not when the browser is cleared.
  'the time you last asked for a code, until you next sign in',
  'until it is read or the tab closes',
];
/** Words the code does not bear out (RL1.1-1). */
const UNTRUE = [/Only this browser uses them/i, /the rest stays until you clear/i, /which holds your email address, your name \(if your sign-in has one\) and the keys/i];

describe("standing requirement 16 and RL1.1-1: the sign-in's own browser data, as the code keeps and sends it", () => {
  it('the named case: About, with sign-in, names what the stored sign-in holds, the one-time value, the random id and where it goes, and when each goes', async () => {
    const page = await about(true);
    const items = [...page.querySelectorAll('li')];
    const device = items.find((li) => li.textContent!.startsWith('On this device when you sign in.'))!;
    const text = device.textContent!.toLowerCase();
    for (const words of KEPT) expect(text, words).toContain(words.toLowerCase());
    expect(device.textContent).toContain('"Sign out" removes it.');
    expect(device.textContent).toContain('sent with your requests to Supabase');
    for (const bad of UNTRUE) expect(device.textContent).not.toMatch(bad);
    // Beside it, the 30-day record, in the next item.
    expect(items[items.indexOf(device) + 1].textContent).toMatch(/^A record of each request for a sign-in code\..*30 days/);
  });

  it('the nearest case: About without sign-in says none of it', async () => {
    const text = (await about(false)).textContent!;
    expect(text).not.toMatch(/keys|email address|random id|sign-in|one-time/i);
  });

  it('another form: the README says the same, item by item', () => {
    const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
    const device = readme.slice(readme.indexOf('- **On this device**'), readme.indexOf('- **A record of each request')).toLowerCase();
    for (const words of KEPT) expect(device, words).toContain(words.toLowerCase());
    expect(device).toContain('"sign out" removes it');
    expect(device).toContain('sent with your requests to supabase');
    for (const bad of UNTRUE) expect(device).not.toMatch(bad);
    expect(readme).toContain('- **A record of each request for a sign-in code**, with the address and network scrambled, for 30 days.');
  });
});
