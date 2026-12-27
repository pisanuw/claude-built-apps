/**
 * Milestone 2 in a real browser, on Playwright's page clock and with the fake Data API of e2e/fixtures.ts: AC-25 (the
 * set by the date at 23:59 and 00:00 UTC, two time zones, the countdown, a set begun before 00:00 UTC, "New programs
 * are ready"), AC-26 ("Share my score"), AC-27 to AC-29 (the crowd line, counted once with the anon key only, and
 * its failures).
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Puzzle } from '../src/core/bank';
import { todaysFive } from '../src/core/day';
import { CROWD_KEY, CROWD_URL, expect, test } from './fixtures';

// Read as a file: Playwright's loader takes no JSON module without an import attribute.
const bank = JSON.parse(readFileSync('src/data/bank.json', 'utf8')) as Puzzle[];
const idsOf = (n: number) => todaysFive(bank, n).map((p) => p.id);
const startLine = (id: number) => `Start: ${bank.find((p) => p.id === id)!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`;

async function openAt(page: Page, iso: string) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date(iso) });
  await page.goto('/');
  await expect(page.locator('#program-heading')).toBeVisible();
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('wis.day.guest')!) as { day: number; ids: number[]; at: number });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
async function play(page: Page, n: number) {
  for (let k = 0; k < n; k++) {
    await press(page, 'It stops');
    await press(page, 'Just run it');
    if (await page.getByRole('button', { name: 'Next program', exact: true }).count()) await press(page, 'Next program');
  }
}

test.describe('AC-25 the set of the date', () => {
  for (const [iso, n] of [
    ['2026-12-26T23:59:00Z', 1],
    ['2026-12-27T00:00:00Z', 2],
    ['2027-02-23T23:59:00Z', 60],
    ['2027-02-24T00:00:00Z', 61],
  ] as const) {
    test(`at ${iso} the page plays set ${n}`, async ({ page }) => {
      await openAt(page, iso);
      expect(await stored(page)).toMatchObject({ day: n, ids: idsOf(n) });
      await expect(page.locator('.card li').first()).toHaveText(startLine(idsOf(n)[0]));
    });
  }

  test('set 61 is set 1 again; set 2 at 00:00 follows set 1 at 23:59 in the same browser after a reload', async ({ page }) => {
    expect(idsOf(61)).toEqual(idsOf(1));
    await openAt(page, '2026-12-26T23:59:30Z');
    expect((await stored(page)).ids).toEqual(idsOf(1));
    await page.clock.runFor(60_000);
    await page.reload();
    expect((await stored(page)).ids).toEqual(idsOf(2));
  });

  test('two browsers in different time zones get the same five ids at the same instant', async ({ browser }) => {
    const seen: number[][] = [];
    for (const timezoneId of ['America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
      const context = await browser.newContext({ timezoneId, reducedMotion: 'reduce' });
      const page = await context.newPage();
      await page.clock.install({ time: new Date('2026-12-27T06:30:00Z') });
      await page.goto('/');
      await expect(page.locator('#program-heading')).toBeVisible();
      expect(await page.evaluate(() => new Date().getDate())).toBeGreaterThan(0);
      seen.push((await stored(page)).ids);
      await context.close();
    }
    expect(seen).toEqual([idsOf(2), idsOf(2), idsOf(2)]);
  });

  test('the day card shows the set and "New programs in H h M min", kept up to date', async ({ page }) => {
    await openAt(page, '2026-12-27T21:54:30Z');
    await play(page, 5);
    await expect(page.locator('.day-number')).toHaveText('Set #2');
    await expect(page.locator('.countdown')).toHaveText('New programs in 2 h 6 min');
    await page.clock.runFor(31_000);
    await expect(page.locator('.countdown')).toHaveText('New programs in 2 h 5 min');
  });

  test('a set begun before 00:00 UTC is finished under its own number; then "New programs are ready" gives the new set', async ({ page }) => {
    await openAt(page, '2026-12-26T23:58:00Z');
    await play(page, 2);
    await page.clock.runFor(3 * 60_000); // 00:01 on 27 December
    await expect(page.locator('#program-heading')).toHaveText('Program 3 of 5');
    await expect(page.locator('.card li').first()).toHaveText(startLine(7));
    await play(page, 3);
    await expect(page.locator('.day-number')).toHaveText('Set #1');
    await expect(page.locator('.countdown')).toHaveCount(0);
    await press(page, 'New programs are ready');
    await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
    await expect(page.locator('#program-heading')).toBeFocused();
    await expect(page.locator('.card li').first()).toHaveText(startLine(2));
    expect(await stored(page)).toMatchObject({ day: 2, ids: idsOf(2), at: 0 });
  });

  test('a day card open at 00:00 UTC turns its countdown into "New programs are ready"', async ({ page }) => {
    await openAt(page, '2026-12-26T23:57:00Z');
    await play(page, 5);
    await expect(page.locator('.countdown')).toHaveText(/New programs in 0 h [1-3] min/);
    await page.clock.runFor(4 * 60_000);
    await expect(page.locator('.countdown')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'New programs are ready' })).toBeVisible();
  });
});

test.describe('AC-26 "Share my score"', () => {
  test('without a share sheet, the clipboard gets exactly three lines and the page says "Copied"', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
    await openAt(page, '2026-12-26T12:00:00Z');
    await play(page, 5);
    await press(page, 'Share my score');
    await expect(page.locator('.share-status')).toHaveText('Copied');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toBe('Will It Stop? #1\n\u25A0\u25A1\u25A0\u25A1\u25A0 110 chips\nhttps://will-it-stop.hintwise.org');
    expect(text.toLowerCase()).not.toMatch(/stops|never|circle|repeat|right|wrong/);
  });

  test('with a share sheet, the sheet gets the same three lines', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { shared: string[] }).shared = [];
      Object.defineProperty(navigator, 'share', { value: async (d: { text: string }) => void (window as unknown as { shared: string[] }).shared.push(d.text) });
      Object.defineProperty(navigator, 'canShare', { value: () => true });
    });
    await openAt(page, '2026-12-26T12:00:00Z');
    await play(page, 5);
    await press(page, 'Share my score');
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['Will It Stop? #1\n\u25A0\u25A1\u25A0\u25A1\u25A0 110 chips\nhttps://will-it-stop.hintwise.org']);
    await expect(page.locator('.share-status')).toBeHidden();
  });
});

test.describe('AC-27 to AC-29 the crowd line', () => {
  test('"Counting the other bets...", then the count: among the first under 10, a rounded share from 10', async ({ page, crowd }) => {
    crowd.counts.set(1, { stops: 80, forever: 49 });
    crowd.mode = 'hang';
    await openAt(page, '2026-12-26T12:00:00Z');
    expect(crowd.calls).toEqual([]);
    await press(page, 'It stops');
    await expect(page.locator('.crowd')).toHaveCount(0);
    expect(crowd.calls).toEqual([]); // before the bet is settled, nothing is asked
    await press(page, 'Just run it');
    await expect(page.locator('.crowd')).toHaveText('Counting the other bets...');
    // That call hangs: after 5 seconds the page gives up and unmarks the program, so a reload counts it again.
    await page.clock.runFor(5_100);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    crowd.mode = 'answer';
    await page.reload();
    await expect(page.locator('.crowd')).toHaveText('62% of 130 bets said it stops.');
    await press(page, 'Next program');
    await press(page, 'It never stops');
    await press(page, 'Just run it');
    await expect(page.locator('.crowd')).toHaveText('You are among the first to bet on this one.');
  });

  test('AC-28: bet, reopened, reloaded: record_bet once per program, then puzzle_tally; only the anon key, no cookie, also with a cookie and a session stored', async ({ page, context, crowd }) => {
    await context.addCookies([{ name: 'session', value: 'secret', url: CROWD_URL }]);
    await page.addInitScript(() => localStorage.setItem('sb-auth-token', JSON.stringify({ access_token: 'user-token' })));
    await openAt(page, '2026-12-26T12:00:00Z');
    await play(page, 5);
    await expect(page.locator('.day-card')).toBeVisible();
    await expect.poll(() => crowd.calls.length).toBe(5);
    await page.getByRole('button', { name: /^Program 1:/ }).click();
    await expect(page.locator('.crowd')).toHaveText('You are among the first to bet on this one.');
    await page.reload();
    await page.getByRole('button', { name: /^Program 1:/ }).click();
    await expect(page.locator('.crowd')).toHaveText('You are among the first to bet on this one.');
    expect(crowd.calls.map((c) => `${c.fn} ${c.body.puzzle}`)).toEqual(['record_bet 1', 'record_bet 4', 'record_bet 7', 'record_bet 10', 'record_bet 13', 'puzzle_tally 1']);
    for (const c of crowd.calls) {
      expect(c.apikey).toBe(CROWD_KEY);
      expect(c.authorization).toBe(`Bearer ${CROWD_KEY}`);
      expect(c.cookie).toBeUndefined();
      expect(c.profile).toBe('app_will_it_stop');
    }
  });

  test('AC-28, two pages of one browser with reduced motion: the tab that follows a bet only reads (acceptance/m2.md)', async ({ context, crowd }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    for (const p of [a, b]) {
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.clock.install({ time: new Date('2026-12-26T12:00:00Z') });
      await p.goto('/');
      await expect(p.locator('#program-heading')).toHaveText('Program 1 of 5');
    }
    for (const [k, id] of [1, 4, 7, 10, 13].entries()) {
      await press(a, 'It stops');
      await press(a, 'Just run it');
      await expect(a.locator('.crowd')).not.toHaveText('Counting the other bets...');
      if (k < 4) {
        // B follows A's write and shows the same result, with the line A's answer gave (R2.2-1): B sends nothing.
        await expect(b.locator('#program-heading')).toHaveText(`Program ${k + 1} of 5`);
        await expect(b.locator('.result h3')).toBeVisible();
        await expect(b.locator('.crowd')).toHaveText((await a.locator('.crowd').textContent())!);
        expect(crowd.calls.filter((c) => c.body.puzzle === id).map((c) => c.fn)).toEqual(['record_bet']);
        await press(a, 'Next program');
      } else {
        // The fifth: B follows to its day card, which shows no result and asks nothing.
        await expect(b.locator('.day-card')).toBeVisible();
        expect(crowd.calls.filter((c) => c.body.puzzle === id).map((c) => c.fn)).toEqual(['record_bet']);
      }
    }
    expect(crowd.calls.filter((c) => c.fn === 'record_bet')).toHaveLength(5);
    expect([...crowd.counts.values()].map((t) => t.stops + t.forever)).toEqual([1, 1, 1, 1, 1]);
  });

  test('R2.2-1: with a record_bet that takes 30 or 100 ms to count, the tab that follows still shows the bet in its line', async ({ context, crowd }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    for (const p of [a, b]) {
      await p.emulateMedia({ reducedMotion: 'reduce' });
      await p.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
      await p.goto('/');
    }
    crowd.counts.set(1, { stops: 80, forever: 49 });
    crowd.counts.set(4, { stops: 30, forever: 69 });
    crowd.recordDelay = 30;
    await press(a, 'It stops');
    await press(a, 'Just run it');
    await expect(a.locator('.crowd')).toHaveText('62% of 130 bets said it stops.');
    await expect(b.locator('.crowd')).toHaveText('62% of 130 bets said it stops.');
    await press(a, 'Next program');
    crowd.recordDelay = 100;
    await press(a, 'It never stops');
    await press(a, 'Just run it');
    await expect(a.locator('.crowd')).toHaveText('30% of 100 bets said it stops.');
    await expect(b.locator('.crowd')).toHaveText('30% of 100 bets said it stops.');
    expect(crowd.calls.map((c) => c.fn)).toEqual(['record_bet', 'record_bet']);
  });

  test('AC-29: a failing count says so; the result, the chips and "Next program" work as normal', async ({ page, crowd }) => {
    crowd.mode = 'fail';
    await openAt(page, '2026-12-26T12:00:00Z');
    await press(page, 'It stops');
    await press(page, 'Just run it');
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await expect(page.locator('.result h3')).toHaveText('You were right');
    await expect(page.locator('.balance')).toHaveText('110');
    await press(page, 'Next program');
    await expect(page.locator('#program-heading')).toHaveText('Program 2 of 5');
  });

  test('AC-29: a count with no answer says "Counting the other bets..." and after 5 seconds that it could not be reached', async ({ page, crowd }) => {
    crowd.mode = 'hang';
    await openAt(page, '2026-12-26T12:00:00Z');
    await press(page, 'It stops');
    await press(page, 'Just run it');
    await expect(page.locator('.crowd')).toHaveText('Counting the other bets...');
    await page.clock.runFor(4_000);
    await expect(page.locator('.crowd')).toHaveText('Counting the other bets...');
    await page.clock.runFor(1_100);
    await expect(page.locator('.crowd')).toHaveText('The crowd count could not be reached.');
    await expect(page.locator('.balance')).toHaveText('110');
    await press(page, 'Next program');
    await expect(page.locator('#program-heading')).toHaveText('Program 2 of 5');
  });
});
