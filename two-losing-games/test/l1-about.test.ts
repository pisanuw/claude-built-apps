// @vitest-environment jsdom
/**
 * Standing requirement 16 (roles/manager/standing-requirements.md; acceptance/launch.md, "Live check, 2026-12-30"; D-83):
 * where About says what this browser keeps, it names what the stored sign-in holds (the email address, the name and
 * the keys, until "Sign out"), beside the random id that stays after "Sign out" and the 30-day record of code requests.
 * The README says the same.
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

describe("standing requirement 16: the sign-in's own browser data", () => {
  it('the named case: About, with sign-in, says the stored sign-in holds the email address, the name and the keys, until "Sign out"', async () => {
    const page = await about(true);
    const items = [...page.querySelectorAll('li')];
    const device = items.find((li) => li.textContent!.startsWith('On this device when you sign in.'))!;
    const text = device.textContent!;
    expect(text).toContain('Your sign-in, which holds your email address, your name (if your sign-in has one) and the keys that keep you signed in');
    expect(text).toContain('"Sign out" removes the sign-in with your email address, name and keys');
    // Beside it: the random id that stays after "Sign out", and the 30-day record, in the next item.
    expect(text).toContain('the random id stays after "Sign out"');
    expect(items[items.indexOf(device) + 1].textContent).toMatch(/^A record of each request for a sign-in code\..*30 days/);
  });

  it('the nearest case: About without sign-in says none of it', async () => {
    const text = (await about(false)).textContent!;
    expect(text).not.toMatch(/keys|email address|random id|sign-in/i);
  });

  it('another form: the README says the same: the email address, the name and the keys until you sign out, the random id kept after it, and the 30-day record', () => {
    const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
    const device = readme.slice(readme.indexOf('- **On this device**'), readme.indexOf('- **A record of each request'));
    expect(device).toContain('your sign-in, which holds your email address, your name (if your sign-in has one) and the keys that keep you signed in, until you sign out');
    expect(device).toContain('a random id for the sign-in code, which stays after you sign out');
    expect(readme).toContain('- **A record of each request for a sign-in code**, with the address and network scrambled, for 30 days.');
  });
});
