/**
 * Milestone 3 in Chromium, against `vite preview` built without Supabase env, where the `#/draft` routes read the
 * tab's draft (DECISIONS D-59), so the test can play and print any deck: AC-36 and AC-38 (the imposter game's pass
 * round, by keyboard), AC-39 to AC-41 (the classroom screen's fit at three sizes, its keys and a remote, teams,
 * auto-advance, full screen), AC-42 to AC-45 (the print sheet in PDF at A4 and Letter, print media in the dark theme,
 * the fit of every word, "Print"), S3-4's held keys on the classroom screen and R2.2-1's name box.
 */
import { expect, test, type Page } from '@playwright/test';

interface Card {
  t: string;
  h?: string;
}
interface Deck {
  title: string;
  topic?: string;
  cards: Card[];
}

/** The draft of `#/draft`, written into the tab before the page loads. */
async function draft(page: Page, deck: Deck) {
  await page.addInitScript((d) => sessionStorage.setItem('share-a-deck.draft', JSON.stringify(d)), deck);
}
/** Opens a route afresh: a goto to the URL already open would not draw it again. */
async function open(page: Page, hash: string) {
  await page.goto('/#/');
  await page.goto(`/${hash}`);
}

const LONG_SPACED = 'Photosynthesis makes sugar from sunlight';
const LONG_SOLID = 'Pneumonoultramicroscopicsilicovolcanoco1';
const HINT_60 = 'Plants use light, water and carbon dioxide to make their foo';
const ARABIC = 'مرحبا بالعالم';

test('the fixtures are the lengths the criteria name', () => {
  expect([...LONG_SPACED].length).toBe(40);
  expect([...LONG_SOLID].length).toBe(40);
  expect([...HINT_60].length).toBe(60);
});

// ---------------------------------------------------------------------------------------------------------------
test.describe('AC-39 the classroom screen fits the viewport', () => {
  const deck: Deck = {
    title: 'Big words',
    cards: [{ t: LONG_SPACED, h: HINT_60 }, { t: LONG_SOLID, h: HINT_60 }, { t: 'Thunderstorm' }, { t: ARABIC, h: 'Arabic' }, { t: 'Cat' }, { t: 'WWWWWWWWWWWW' }],
  };

  /** Starts a round and passes until `word` is on screen (the deck has six cards). */
  async function showWord(page: Page, word: string, clue: boolean) {
    await open(page, '#/draft/screen');
    await page.getByRole('button', { name: 'Start round' }).click();
    if (clue) await page.getByRole('button', { name: 'Show clue' }).click();
    for (let i = 0; i < 6 && (await page.locator('.stage-word').textContent()) !== word; i++) await page.keyboard.press('ArrowDown');
    await expect(page.locator('.stage-word')).toHaveText(word);
  }

  async function measure(page: Page) {
    return page.evaluate(() => {
      const r = (e: Element | null) => (e ? e.getBoundingClientRect().toJSON() : null);
      const word = document.querySelector<HTMLElement>('.stage-word')!;
      const box = document.querySelector<HTMLElement>('.stage-word-box')!;
      const hint = document.querySelector<HTMLElement>('.stage-hint')!;
      const controls = [...document.querySelectorAll<HTMLElement>('.stage-controls button, .stage-controls a')].map((b) => ({ name: b.textContent, ...b.getBoundingClientRect().toJSON() }));
      const visible = (e: Element | null) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
      return {
        vw: innerWidth,
        vh: innerHeight,
        sw: document.documentElement.scrollWidth,
        sh: document.documentElement.scrollHeight,
        scrollY,
        word: r(word),
        wordFont: parseFloat(getComputedStyle(word).fontSize),
        wordFits: word.scrollWidth <= word.clientWidth && box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth,
        box: r(box),
        hint: hint.hidden ? null : r(hint),
        hintFits: hint.scrollWidth <= hint.clientWidth,
        controls,
        topBar: visible(document.querySelector('.top-bar')),
        footer: visible(document.querySelector('#fake-footer')),
        dir: word.getAttribute('dir'),
        direction: getComputedStyle(word).direction,
        timerBar: visible(document.querySelector('.timer-bar')),
        scoreboard: visible(document.querySelector('.stage-score')),
      };
    });
  }

  const inside = (r: { left: number; top: number; right: number; bottom: number }, vw: number, vh: number) => r.left >= 0 && r.top >= 0 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5;

  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
    [1024, 768],
  ]) {
    test(`at ${width} x ${height}: the 40-character cards with a 60-character clue fit with no scroll; the page is the stage alone`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await draft(page, deck);
      // The deploy adds its footer after #app; a stand-in shows that the stage hides it.
      await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.body.append(Object.assign(document.createElement('footer'), { id: 'fake-footer', textContent: 'A footer' }))));
      for (const word of [LONG_SPACED, LONG_SOLID]) {
        await showWord(page, word, true);
        const m = await measure(page);
        expect(m.sw, word).toBeLessThanOrEqual(m.vw);
        expect(m.sh, word).toBeLessThanOrEqual(m.vh);
        expect(m.scrollY).toBe(0);
        expect(inside(m.word!, m.vw, m.vh), word).toBe(true);
        expect(m.hint, 'the clue is shown').not.toBeNull();
        expect(inside(m.hint!, m.vw, m.vh)).toBe(true);
        expect(m.hint!.bottom).toBeLessThanOrEqual(m.box!.bottom + 0.5);
        expect(m.wordFits, `${word}: no clipped text`).toBe(true);
        expect(m.hintFits).toBe(true);
        for (const c of m.controls) {
          expect(inside(c, m.vw, m.vh), c.name ?? '').toBe(true);
          expect(c.height, c.name ?? '').toBeGreaterThanOrEqual(44);
          expect(c.width, c.name ?? '').toBeGreaterThanOrEqual(44);
        }
        expect(m.topBar).toBe(false);
        expect(m.footer).toBe(false);
        expect(m.timerBar).toBe(true);
        expect(m.scoreboard).toBe(true);
        expect(m.dir).toBe('auto');
      }
      // Leaving the round brings the page's bar and footer back.
      await page.getByRole('link', { name: 'Back to the deck' }).click();
      await expect(page.locator('.top-bar')).toBeVisible();
      await expect(page.locator('#fake-footer')).toBeVisible();
    });
  }

  test('at 1280 x 720 a word of 12 characters or fewer is at least 96 px high; an Arabic word is drawn right to left', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await draft(page, deck);
    // In the page's own font and in two wider ones (a CI runner's system font differs from this session's).
    for (const font of ['', 'DejaVu Sans', 'Liberation Sans']) {
      for (const word of ['Thunderstorm', 'WWWWWWWWWWWW', 'Cat']) {
        await showWord(page, word, false);
        if (font) {
          await page.addStyleTag({ content: `.stage-word { font-family: '${font}', sans-serif !important; }` });
          // A change of size fits the word again, now in this font.
          await page.setViewportSize({ width: 1280, height: 719 });
          await page.setViewportSize({ width: 1280, height: 720 });
          await expect(page.locator('.stage-word')).toHaveText(word);
        }
        const m = await measure(page);
        expect(m.wordFont, `${word} ${font}`).toBeGreaterThanOrEqual(96);
        expect(m.word!.height, `${word} ${font}`).toBeGreaterThanOrEqual(96);
        expect(m.wordFits, `${word} ${font}`).toBe(true);
        expect(m.sh).toBeLessThanOrEqual(m.vh);
      }
    }
    await showWord(page, ARABIC, true);
    const m = await measure(page);
    expect(m.dir).toBe('auto');
    expect(m.direction).toBe('rtl');
  });
});

// ---------------------------------------------------------------------------------------------------------------
test.describe('AC-40 and AC-41 the classroom screen in play', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  const counts = (page: Page) => page.locator('.stage-score');

  test('the keys and a presentation remote’s Page Down and Page Up; Space on a focused button means Correct', async ({ page }) => {
    await open(page, '#/starter/animals/screen');
    await page.getByRole('button', { name: 'Start round' }).click();
    const first = await page.locator('.stage-word').textContent();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await expect(counts(page)).toHaveText('Correct: 3Passed: 0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('p');
    await expect(counts(page)).toHaveText('Correct: 3Passed: 2');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    await expect(counts(page)).toHaveText('Correct: 0Passed: 0');
    await expect(page.locator('.stage-word')).toHaveText(first!);
    await page.keyboard.press('b');
    await expect(page.locator('.stage-word')).toBeHidden();
    await expect(page.locator('.stage-hidden')).toBeVisible();
    await page.keyboard.press('.');
    await expect(page.locator('.stage-word')).toBeVisible();
    await page.keyboard.press('Shift+?');
    await expect(page.getByRole('region', { name: 'Keys' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: 'Keys' })).toBeHidden();
    // A mouse click leaves the focus on "Hide word"; Space then means Correct, and does not press it again.
    await page.getByRole('button', { name: 'Hide word' }).click();
    await expect(page.locator('.stage-word')).toBeHidden();
    await page.keyboard.press('Space');
    await expect(counts(page)).toHaveText('Correct: 1Passed: 0');
    await expect(page.locator('.stage-word')).toBeHidden();
    // Enter on a focused button presses it.
    await page.keyboard.press('Enter');
    await expect(page.locator('.stage-word')).toBeVisible();
    await expect(counts(page)).toHaveText('Correct: 1Passed: 0');
    // No key scrolls the page.
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

  test('S3-4: a held key acts once', async ({ page }) => {
    await open(page, '#/starter/animals/screen');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.keyboard.down('PageDown');
    await page.keyboard.down('PageDown');
    await page.keyboard.down('PageDown');
    await page.keyboard.up('PageDown');
    await expect(counts(page)).toHaveText('Correct: 1Passed: 0');
    await page.getByRole('button', { name: 'Correct' }).focus();
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    await expect(counts(page)).toHaveText('Correct: 2Passed: 0');
  });

  test('teams, the timer bar and its big number, "T", auto-advance, and the scoreboard at the end', async ({ page }) => {
    await page.clock.install();
    await open(page, '#/starter/space/screen');
    await page.getByLabel('Round time').selectOption('30');
    await page.getByLabel('Next word every').selectOption('5');
    await page.getByLabel('Teams', { exact: true }).selectOption('2');
    await page.getByLabel('Team 1 name').fill('Red');
    await page.getByLabel('Team 2 name').fill('Blue');
    await page.getByLabel('Game ends').selectOption('rounds:1');
    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(page.getByText('Red is up next')).toBeVisible();
    await page.getByRole('button', { name: 'Start round' }).click();
    await expect(page.locator('.stage-team')).toHaveText('Red is playing');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.stage-teams li.active')).toHaveText('Red 2');
    const word = await page.locator('.stage-word').textContent();
    await page.clock.runFor(4900);
    await expect(page.locator('.stage-word')).toHaveText(word!);
    await page.clock.runFor(200);
    await expect(page.locator('.stage-word')).not.toHaveText(word!);
    await expect(page.locator('.timer-num')).toHaveText('25');
    const fill = await page.locator('.timer-fill').evaluate((e) => e.getBoundingClientRect().width / e.parentElement!.getBoundingClientRect().width);
    expect(fill).toBeGreaterThan(0.8);
    expect(fill).toBeLessThan(0.86);
    await page.keyboard.press('t');
    await expect(page.locator('.stage-paused')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.locator('.timer-num')).toHaveText('25');
    await page.keyboard.press('t');
    await page.clock.runFor(26_000);
    await expect(page.getByText('Blue is up next')).toBeVisible();
    await page.getByRole('button', { name: 'Start round' }).click();
    await expect(page.locator('.stage-team')).toHaveText('Blue is playing');
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(31_000);
    await expect(page.locator('.winner')).toHaveText('Red wins');
    const rows = await page.locator('.scoreboard tbody tr').allTextContents();
    expect(rows).toEqual(['Red12', 'Blue11']);
  });

  test('full screen is asked for through the Fullscreen API; without it the button is not drawn', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __fs: number }).__fs = 0;
      Element.prototype.requestFullscreen = function () {
        (window as unknown as { __fs: number }).__fs++;
        return Promise.resolve();
      };
    });
    await open(page, '#/starter/animals/screen');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.getByRole('button', { name: 'Full screen' }).click();
    await page.keyboard.press('f');
    expect(await page.evaluate(() => (window as unknown as { __fs: number }).__fs)).toBe(2);
  });

  test('without the Fullscreen API the button is hidden and F does nothing', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
    await open(page, '#/starter/animals/screen');
    await page.getByRole('button', { name: 'Start round' }).click();
    await expect(page.getByRole('button', { name: 'Correct' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Full screen' })).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(page.locator('.stage-word')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------------------------
test.describe('AC-36 and AC-38 the imposter game on one phone', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('4 players, 1 imposter: before "Show my word" the word is nowhere in the text, the accessibility tree or a live region; it is hidden before the next player', async ({ page }) => {
    await page.clock.install();
    await open(page, '#/starter/animals/imposter');
    await page.getByRole('button', { name: 'Start game' }).click();
    const before: string[] = [];
    const secrets: string[] = [];
    for (let i = 1; i <= 4; i++) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Pass to Player ${i}`);
      const mainText = await page.locator('main').innerText();
      before.push(mainText, await page.locator('body').innerText(), await page.locator('body').ariaSnapshot(), await page.locator('[role="status"]').allTextContents().then((t) => t.join(' ')));
      expect(await page.locator('main .imposter-body').evaluate((e) => [...e.querySelectorAll('*')].map((x) => x.tagName).join(','))).toBe('H1,DIV,BUTTON');
      await page.clock.runFor(600);
      await page.getByRole('button', { name: 'Show my word' }).click();
      await expect(page.getByRole('button', { name: 'Hide and pass on' })).toBeFocused();
      secrets.push((await page.locator('.secret-word').textContent())!);
      await page.getByRole('button', { name: 'Hide and pass on' }).click();
      // The next screen is drawn without it.
      if (i < 4) await expect(page.locator('.secret')).toHaveCount(0);
    }
    expect(secrets.filter((s) => s === 'You are the imposter').length).toBe(1);
    const word = secrets.find((s) => s !== 'You are the imposter')!;
    expect(secrets.filter((s) => s === word).length).toBe(3);
    const re = new RegExp(`\\b${word}\\b`, 'i');
    for (const t of before) expect(t).not.toMatch(re);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Talk about the word');
    await expect(page.locator('main')).not.toContainText(word);
  });

  test('by keyboard alone: every step with Tab, Enter and Space, the focus on each main button, the auto-hide after 15 s, and the reveal said once', async ({ page }) => {
    await page.clock.install();
    await open(page, '#/starter/food/imposter');
    // The live region's changes, recorded as they happen.
    await page.evaluate(() => {
      const w = window as unknown as { __said: string[] };
      w.__said = [];
      new MutationObserver(() => w.__said.push(document.querySelector('main [role="status"]')!.textContent ?? '')).observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true });
    });
    await expect(page.getByRole('button', { name: 'Start game' })).toBeFocused();
    // Tab to the players box, set 3, back to Start with Shift+Tab.
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Players (3 to 12)')).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('3');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeFocused();
    await page.keyboard.press('Enter');
    for (let i = 1; i <= 3; i++) {
      await expect(page.getByRole('button', { name: 'Show my word' })).toBeFocused();
      await page.clock.runFor(600);
      await page.keyboard.press(i === 2 ? 'Space' : 'Enter');
      await expect(page.getByRole('button', { name: 'Hide and pass on' })).toBeFocused();
      if (i === 1) {
        // Left alone, the word hides itself after 15 seconds and says so.
        await page.clock.runFor(15_000);
        await expect(page.locator('.secret')).toHaveCount(0);
        await expect(page.locator('p.notice')).toHaveText('Your word was hidden after 15 seconds with no action.');
        await expect(page.getByRole('button', { name: 'Show my word' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Pass on' })).toBeFocused();
        await page.keyboard.press('Enter');
        continue;
      }
      await page.keyboard.press('Enter');
    }
    await expect(page.getByRole('button', { name: 'Reveal' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Show who the imposters were?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yes, show them' })).toBeFocused();
    const before = await page.evaluate(() => (window as unknown as { __said: string[] }).__said.length);
    await page.keyboard.press('Space');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('The word was ');
    await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
    await page.clock.runFor(20_000);
    const said = await page.evaluate((n) => (window as unknown as { __said: string[] }).__said.slice(n), before);
    const reveals = [...new Set(said)].filter((s) => s.startsWith('The word was'));
    expect(reveals.length).toBe(1);
    // Every control has a visible focus ring.
    const ring = await page.getByRole('button', { name: 'Play again' }).evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(ring).not.toBe('none');
  });

  test('R2.2-1: a letter typed into the middle of a full 20-character name changes nothing, and the caret stays', async ({ page }) => {
    await open(page, '#/starter/animals/imposter');
    const box = page.getByLabel('Player 1 name');
    await box.fill('ABCDEFGHIJKLMNOPQRST');
    await box.evaluate((e: HTMLInputElement) => e.setSelectionRange(3, 3));
    await page.keyboard.type('x');
    await expect(box).toHaveValue('ABCDEFGHIJKLMNOPQRST');
    expect(await box.evaluate((e: HTMLInputElement) => e.selectionStart)).toBe(3);
    await box.fill('Red Dragons');
    await box.evaluate((e: HTMLInputElement) => e.setSelectionRange(4, 4));
    await page.keyboard.insertText('Mighty Fire ');
    await expect(box).toHaveValue('Red Mighty FiDragons');
    await box.fill('');
    await page.keyboard.type('🦊'.repeat(25));
    expect([...(await box.inputValue())].length).toBe(20);
  });
});

// ---------------------------------------------------------------------------------------------------------------
/** The pages of a PDF and the size of the first, in points. */
function pdfInfo(pdf: Buffer) {
  const s = pdf.toString('latin1');
  const pages = (s.match(/\/Type\s*\/Page\b/g) ?? []).length;
  const box = s.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  return { pages, width: Number(box?.[1]), height: Number(box?.[2]) };
}

const thirty: Deck = { title: 'Thirty', cards: Array.from({ length: 30 }, (_, i) => ({ t: `Word ${i + 1}`, h: `Clue ${i + 1}` })) };

test.describe('AC-42 the PDF: 12 cards a page at A4 and at Letter', () => {
  for (const [paper, w, h] of [
    ['a4', 595, 842],
    ['letter', 612, 792],
  ] as const) {
    test(`30 cards at ${paper}: 3 pages of 12, 12 and 6 cards in 3 columns and 4 rows, all one size`, async ({ page }) => {
      await draft(page, thirty);
      await open(page, '#/draft/print');
      await page.getByLabel('Paper').selectOption(paper);
      const pdf = pdfInfo(await page.pdf({ preferCSSPageSize: true }));
      expect(pdf.pages).toBe(3);
      expect(Math.round(pdf.width)).toBe(w);
      expect(Math.round(pdf.height)).toBe(h);
      // Asked for the paper by name too, the same three pages.
      expect(pdfInfo(await page.pdf({ format: paper === 'a4' ? 'A4' : 'Letter' })).pages).toBe(3);
      await page.emulateMedia({ media: 'print' });
      const layout = await page.evaluate(() =>
        [...document.querySelectorAll('.sheet-page')].map((p) => {
          const cards = [...p.querySelectorAll('.print-card')].map((c) => c.getBoundingClientRect());
          const round = (n: number) => Math.round(n * 10) / 10;
          return {
            n: cards.length,
            columns: new Set(cards.map((c) => round(c.left))).size,
            rows: new Set(cards.map((c) => round(c.top))).size,
            sizes: new Set(cards.map((c) => `${round(c.width)}x${round(c.height)}`)).size,
          };
        }),
      );
      expect(layout).toEqual([
        { n: 12, columns: 3, rows: 4, sizes: 1 },
        { n: 12, columns: 3, rows: 4, sizes: 1 },
        { n: 6, columns: 3, rows: 2, sizes: 1 },
      ]);
    });
  }

  test('the paper follows the region: Letter for en-US, A4 for en-GB', async ({ browser }) => {
    for (const [locale, paper] of [
      ['en-US', 'letter'],
      ['es-MX', 'letter'],
      ['en-GB', 'a4'],
      ['fr-FR', 'a4'],
    ]) {
      const ctx = await browser.newContext({ locale });
      const page = await ctx.newPage();
      await page.goto('/#/starter/animals/print');
      await expect(page.getByLabel('Paper'), locale).toHaveValue(paper);
      await ctx.close();
    }
  });

  test('200 cards make 17 pages', async ({ page }) => {
    await draft(page, { title: 'Two hundred', cards: Array.from({ length: 200 }, (_, i) => ({ t: `Card number ${i + 1}` })) });
    await open(page, '#/draft/print');
    for (const paper of ['a4', 'letter']) {
      await page.getByLabel('Paper').selectOption(paper);
      expect(pdfInfo(await page.pdf({ preferCSSPageSize: true })).pages, paper).toBe(17);
    }
  });
});

test.describe('AC-43 only the sheet goes on paper, black on white', () => {
  test('in the dark theme: no header, sign-in, theme button, controls or footer; black text on white; cut lines; clues; the word list in two columns', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('hw-theme', 'dark'));
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.body.append(Object.assign(document.createElement('footer'), { id: 'fake-footer', textContent: 'A footer' }))));
    await draft(page, thirty);
    await open(page, '#/draft/print');
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    await page.emulateMedia({ media: 'print' });
    const shown = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0);
    for (const sel of ['.top-bar', 'hw-theme-toggle', '#signin', '.print-controls', '#fake-footer']) expect(await shown(sel), sel).toBe(false);
    expect(await shown('.sheet')).toBe(true);
    const colours = await page.evaluate(() => ({
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      page: getComputedStyle(document.querySelector('.sheet-page')!).backgroundColor,
      word: getComputedStyle(document.querySelector('.print-word')!).color,
    }));
    expect(colours).toEqual({ html: 'rgb(255, 255, 255)', body: 'rgb(255, 255, 255)', page: 'rgb(255, 255, 255)', word: 'rgb(0, 0, 0)' });
    const border = (n: number) => page.locator('.print-card').nth(n).evaluate((e) => [getComputedStyle(e).borderTopStyle, getComputedStyle(e).borderRightStyle, getComputedStyle(e).borderBottomStyle, getComputedStyle(e).borderLeftStyle]);
    expect(await border(0)).toEqual(['dotted', 'dotted', 'dotted', 'dotted']);
    expect(await border(4)).toEqual(['none', 'dotted', 'dotted', 'none']);
    await page.emulateMedia({ media: 'screen' });
    await page.getByLabel('Cut lines').uncheck();
    await page.getByLabel('Show clues').check();
    await page.emulateMedia({ media: 'print' });
    expect(await border(0)).toEqual(['none', 'none', 'none', 'none']);
    const sizes = await page.locator('.print-card').first().evaluate((c) => [parseFloat(getComputedStyle(c.querySelector('.print-word')!).fontSize), parseFloat(getComputedStyle(c.querySelector('.print-clue')!).fontSize)]);
    expect(sizes[1]).toBeLessThan(sizes[0]);
    await expect(page.locator('.print-card .print-clue').first()).toHaveText('Clue 1');
    await page.emulateMedia({ media: 'screen' });
    await page.getByLabel('Format').selectOption('list');
    await page.emulateMedia({ media: 'print' });
    const list = await page.locator('ol.print-list').evaluate((e) => ({ columns: getComputedStyle(e).columnCount, style: getComputedStyle(e.querySelector('li')!).listStyleType, items: e.querySelectorAll('li').length }));
    expect(list).toEqual({ columns: '2', style: 'decimal', items: 30 });
    expect(await page.locator('.print-card').count()).toBe(0);
    const pdf = pdfInfo(await page.pdf({ preferCSSPageSize: true }));
    expect(pdf.pages).toBe(1);
  });
});

test.describe('AC-44 every word fits its card, from 28 pt down, never below 11 pt', () => {
  const cards: Card[] = [
    'A',
    'Cat',
    'Thunderstorm',
    'WWWWWWWWWWWWWWWWWWWW',
    LONG_SPACED,
    LONG_SOLID,
    'W'.repeat(40),
    'Extraordinarily long words in a row here',
    ARABIC,
    '光合作用是植物利用光能把二氧化碳和水合成有机物的过程四十个字符长度',
    '🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊',
    'Ça va très bien, merci beaucoup, señor!',
  ].map((t) => ({ t, h: HINT_60 }));

  for (const paper of ['a4', 'letter']) {
    test(`at ${paper}, with and without clues`, async ({ page }) => {
      await draft(page, { title: 'Fit', cards });
      await open(page, '#/draft/print');
      await page.getByLabel('Paper').selectOption(paper);
      for (const clues of [false, true]) {
        if (clues) await page.getByLabel('Show clues').check();
        for (const media of ['screen', 'print'] as const) {
          await page.emulateMedia({ media });
          const words = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('.print-word')].map((e) => ({
              t: e.textContent,
              fitsW: e.scrollWidth <= e.clientWidth,
              fitsH: e.scrollHeight <= e.clientHeight,
              pt: (parseFloat(getComputedStyle(e).fontSize) * 72) / 96,
              dir: e.getAttribute('dir'),
              direction: getComputedStyle(e).direction,
            })),
          );
          expect(words.length).toBe(12);
          for (const w of words) {
            expect(w.fitsW, `${paper} ${media} clues ${clues}: ${w.t}`).toBe(true);
            expect(w.fitsH, `${paper} ${media} clues ${clues}: ${w.t}`).toBe(true);
            expect(w.pt).toBeGreaterThanOrEqual(11 - 0.01);
            expect(w.pt).toBeLessThanOrEqual(28 + 0.01);
            expect(w.dir).toBe('auto');
          }
          expect(words[0].pt).toBeCloseTo(28, 1);
          expect(words[1].pt).toBeCloseTo(28, 1);
          expect(words.find((w) => w.t === ARABIC)!.direction).toBe('rtl');
        }
        await page.emulateMedia({ media: 'screen' });
      }
    });
  }
});

test.describe('AC-45 "Print"', () => {
  test('calls window.print once and sends print_opened with its format only; "Back to the deck" returns', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __printed: number; __events: unknown[]; print: () => void; hintwise: { track: (n: string, p?: unknown) => void } };
      w.__printed = 0;
      w.__events = [];
      w.print = () => void w.__printed++;
      w.hintwise = { track: (n, p) => void w.__events.push([n, p]) };
    });
    await open(page, '#/starter/animals');
    await page.getByRole('button', { name: 'Print cards' }).click();
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
    await page.getByLabel('Format').selectOption('list');
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { __events: unknown[] }).__events)).toEqual([
      ['print_opened', { format: 'cards' }],
      ['print_opened', { format: 'list' }],
    ]);
    await page.getByRole('link', { name: 'Back to the deck' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Animals');
    await expect(page.getByRole('button', { name: 'Print cards' })).toBeVisible();
  });
});

test.describe('the new screens on a phone', () => {
  for (const width of [375, 320]) {
    test(`at ${width} px the deck page, the classroom setup, the imposter setup and the print view do not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 667 });
      for (const hash of ['#/starter/actions', '#/starter/actions/screen', '#/starter/actions/imposter', '#/starter/actions/print']) {
        await open(page, hash);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Actions to act out');
        expect(await page.evaluate(() => document.documentElement.scrollWidth), hash).toBeLessThanOrEqual(width);
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
test.describe('milestone 3 round 1 fixes', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('R3.1-1, R3.1-5: the talk screen shows "Resume" only while it is paused, also with the reveal question on show', async ({ page }) => {
    await page.clock.install();
    await open(page, '#/starter/animals/imposter');
    await page.getByRole('button', { name: 'Start game' }).click();
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(600);
      await page.getByRole('button', { name: 'Show my word' }).click();
      await page.getByRole('button', { name: 'Hide and pass on' }).click();
    }
    await expect(page.getByRole('button', { name: 'Reveal' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
    await expect(page.getByText('Paused', { exact: true })).toBeHidden();
    const hide = (h: boolean) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
        document.dispatchEvent(new Event('visibilitychange'));
      }, h);
    await hide(true);
    await hide(false);
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await expect(page.locator('.paused')).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reveal' })).toBeFocused();
    await page.getByRole('button', { name: 'Reveal' }).click();
    await hide(true);
    await hide(false);
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yes, show them' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.getByRole('button', { name: 'Yes, show them' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
    // No element with the hidden attribute is drawn anywhere on the page.
    const drawn = await page.evaluate(() => [...document.querySelectorAll('[hidden]')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.outerHTML.slice(0, 60)));
    expect(drawn).toEqual([]);
  });

  test('R3.1-3: Enter held on "Print cards" opens the print view and prints nothing', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __printed: number; __events: unknown[]; print: () => void; hintwise: { track: (n: string, p?: unknown) => void } };
      w.__printed = 0;
      w.__events = [];
      w.print = () => void w.__printed++;
      w.hintwise = { track: (n, p) => void w.__events.push([n, p]) };
    });
    await open(page, '#/starter/animals');
    await page.getByRole('button', { name: 'Print cards' }).focus();
    await page.keyboard.down('Enter');
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeFocused();
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __events: unknown[] }).__events)).toEqual([]);
    // The nearest case: a fresh press prints.
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
  });

  test('R3.1-4, R3.2-1: a word list prints on named pages with a 10 mm margin, at the width of their content area', async ({ page }) => {
    await draft(page, { title: 'Two hundred', cards: Array.from({ length: 200 }, (_, i) => ({ t: `Card number ${i + 1}` })) });
    await open(page, '#/draft/print');
    // The page rules themselves: the list's pages have a 10 mm margin and the paper's size; the cards' have none.
    const rules = await page.evaluate(() => {
      const out: Record<string, { margin: string; size: string }> = {};
      for (const sheet of [...document.styleSheets]) {
        for (const r of [...sheet.cssRules]) {
          if (r instanceof CSSPageRule && r.selectorText) out[r.selectorText] = { margin: r.style.getPropertyValue('margin'), size: r.style.getPropertyValue('size') };
        }
      }
      return out;
    });
    expect(rules).toEqual({
      'sad-a4': { margin: '0px', size: 'a4' },
      'sad-letter': { margin: '0px', size: 'letter' },
      'sad-a4-list': { margin: '10mm', size: 'a4' },
      'sad-letter-list': { margin: '10mm', size: 'letter' },
    });
    await page.getByLabel('Format').selectOption('list');
    const mm = 96 / 25.4;
    for (const [paper, name, widthMm] of [
      ['a4', 'sad-a4-list', 210],
      ['letter', 'sad-letter-list', 215.9],
    ] as const) {
      await page.emulateMedia({ media: 'screen' });
      await page.getByLabel('Paper').selectOption(paper);
      await page.emulateMedia({ media: 'print' });
      const list = await page.locator('.sheet-list').evaluate((e) => ({ page: getComputedStyle(e).getPropertyValue('page'), padding: getComputedStyle(e).paddingTop, width: e.getBoundingClientRect().width }));
      expect({ page: list.page, padding: list.padding }, paper).toEqual({ page: name, padding: '0px' });
      // The page's content area is the paper less 10 mm a side: a wider list would be shrunk to fit, or cut (R3.2-1).
      expect(Math.abs(list.width - (widthMm - 20) * mm), `${paper}: ${list.width} px`).toBeLessThan(1);
      const pdf = pdfInfo(await page.pdf({ preferCSSPageSize: true }));
      expect(pdf.pages, paper).toBeGreaterThan(1);
      expect(Math.round(pdf.width)).toBe(paper === 'a4' ? 595 : 612);
    }
    // The cards keep their own page with no margin (their cut lines sit 10 mm inside).
    await page.emulateMedia({ media: 'screen' });
    await page.getByLabel('Format').selectOption('cards');
    await page.emulateMedia({ media: 'print' });
    expect(await page.locator('.sheet-page').first().evaluate((e) => getComputedStyle(e).getPropertyValue('page'))).toBe('sad-letter');
    expect(await page.locator('.sheet-scroll').evaluate((e) => getComputedStyle(e).backgroundImage + getComputedStyle(e).backgroundColor)).toBe('nonergba(0, 0, 0, 0)');
  });

  test('R3.1-6: at 375 px a 40-character word with no space is fitted on the classroom stage, and no "break" is left on the next word', async ({ page }) => {
    await draft(page, { title: 'Narrow', cards: [{ t: LONG_SOLID }, { t: 'W'.repeat(40) }, { t: LONG_SPACED }, { t: 'Cat' }, { t: 'Dog' }] });
    for (const [w, h] of [
      [375, 667],
      [320, 568],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await open(page, '#/draft/screen');
      await page.getByRole('button', { name: 'Start round' }).click();
      for (let i = 0; i < 5; i++) {
        const m = await page.evaluate(() => {
          const word = document.querySelector<HTMLElement>('.stage-word')!;
          const box = document.querySelector<HTMLElement>('.stage-word-box')!;
          return { t: word.textContent, fits: word.scrollWidth <= word.clientWidth && box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight, cls: word.className };
        });
        expect(m.fits, `${w}: ${m.t}`).toBe(true);
        if (m.t === LONG_SPACED || m.t === 'Cat' || m.t === 'Dog') expect(m.cls, `${w}: ${m.t}`).not.toContain('break');
        await page.keyboard.press('ArrowDown');
      }
    }
  });

  test('R3.1-7, R3.2-2: F5 during a classroom round is cancelled, so the browser does not reload; before the round it is not', async ({ page }) => {
    // Headless Chromium does not reload on a synthesized F5 (R3.2-2), so the step reads what the page did with the
    // key: a listener on the window, after the page's own, records whether F5's default was cancelled.
    await page.addInitScript(() => {
      const w = window as unknown as { __f5: boolean[] };
      w.__f5 = [];
      window.addEventListener('keydown', (e) => {
        if (e.key === 'F5') w.__f5.push(e.defaultPrevented);
      });
    });
    await open(page, '#/starter/animals/screen');
    const f5 = () => page.evaluate(() => (window as unknown as { __f5: boolean[] }).__f5);
    await page.keyboard.press('F5');
    expect(await f5()).toEqual([false]);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('F5');
    await page.keyboard.press('Control+F5');
    expect(await f5()).toEqual([false, true, false]);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.stage-score')).toHaveText('Correct: 2Passed: 0');
  });
});
