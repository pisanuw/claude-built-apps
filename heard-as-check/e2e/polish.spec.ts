import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { ANN, fakeHub, fakeSupabase, pdf, useFakes } from './fakes';

/**
 * AC-72, AC-73 and AC-75 on the built page with the production values, every
 * outside service a fake, at a 375 px phone and at 1280 px, in the light and
 * the dark theme. At every screen of the main flow (home, an example, the
 * sign-in panel and its code box, the upload box, a result and each tab, the
 * save form, documents, a document's runs and a comparison, keys with a new
 * key, your data, the account panel, What we keep):
 * - axe with the tags wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa finds
 *   no violation (AC-72);
 * - the page does not scroll sideways, and every control is at least 44 by
 *   44 px, a checkbox with the label that takes its click (AC-73).
 */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export async function axe(page: Page): Promise<{ id: string; impact: string | null; nodes: string[] }[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
  return page.evaluate(async (tags) => {
    const w = window as unknown as { axe: { run: (c: Document, o: unknown) => Promise<{ violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[] }> } };
    const r = await w.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
  }, TAGS);
}

/** Every visible control smaller than 44 by 44 px; a checkbox or radio counts with its label. */
export async function smallControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="tab"], [tabindex="0"], hw-theme-toggle';
    for (const e of document.querySelectorAll<HTMLElement>(sel)) {
      if (!e.getClientRects().length || e.closest('[hidden]')) continue;
      if (getComputedStyle(e).visibility === 'hidden') continue;
      // The footer belongs to the deploy, not to the app; it is not in this build.
      let box = e;
      if (e instanceof HTMLInputElement && (e.type === 'checkbox' || e.type === 'radio')) box = (e.closest('label') as HTMLElement | null) ?? e;
      const r = box.getBoundingClientRect();
      // Off the screen sideways is unreachable on a phone, and the page's scrollWidth does not show a box past the left edge.
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) out.push(`${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}" off the screen: ${Math.round(r.left)} to ${Math.round(r.right)}`);
      if (r.width < 44 - 0.5 || r.height < 44 - 0.5) out.push(`${e.tagName.toLowerCase()}${e.className ? `.${String(e.className).split(' ')[0]}` : ''} "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-72, AC-73, AC-75: every screen of the main flow at ${width} px in the ${theme} theme: axe clean, nothing sideways, 44 px controls`, async ({ page }) => {
      // About 20 screens, each with axe and a measure of every control: a shared CI runner needs room.
      test.setTimeout(400_000);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((t) => {
        try {
          localStorage.setItem('hw-theme', t);
        } catch {
          /* blocked */
        }
      }, theme);
      const db = fakeSupabase();
      await useFakes(page, db, fakeHub(['good-table', 'no-alt']));
      const issues: string[] = [];
      const t0 = Date.now();
      const audit = async (screen: string) => {
        console.log(`${width} px ${theme}: ${screen} at ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        expect(await page.evaluate(() => document.documentElement.dataset.theme), screen).toBe(theme);
        for (const v of await axe(page)) issues.push(`${screen}: axe ${v.id} (${v.impact}) at ${v.nodes.join(', ')}`);
        const over = await sideways(page);
        if (over > 0) issues.push(`${screen}: scrolls sideways by ${over} px`);
        if (width === 375) for (const c of await smallControls(page)) issues.push(`${screen}: control under 44 px: ${c}`);
      };
      await page.goto('/');
      await audit('home, signed out');
      await page.locator('details.what-we-keep summary').click();
      await audit('What we keep');
      await page.getByRole('button', { name: 'Hebrew stored in visual order, with no ActualText', exact: true }).click();
      const result = page.locator('#result-area .result');
      await expect(result.locator('#result-heading')).toHaveText('Example: Hebrew stored in visual order, with no ActualText');
      await result.locator('summary', { hasText: 'Download report' }).click();
      await audit('example, Transcript');
      for (const tab of ['Differences (1)', 'veraPDF', 'Not covered']) {
        await result.getByRole('tab', { name: tab, exact: true }).click();
        await audit(`example, ${tab}`);
      }
      await page.getByRole('button', { name: 'Email code' }).click();
      await expect(page.getByRole('textbox', { name: 'Email for a sign-in code' })).toBeVisible();
      await audit('sign-in panel');
      await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(ANN.email);
      await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
      await expect(page.getByLabel('Sign-in code')).toBeVisible();
      await audit('sign-in panel, the code box');
      await page.getByLabel('Sign-in code').fill('123456');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(page.getByRole('button', { name: /ann@example\.com/ })).toBeVisible();
      await expect(page.locator('input[type="file"]')).toBeVisible();
      await audit('upload box');

      for (const name of ['report-v1.pdf', 'report-v2.pdf']) {
        await page.locator('input[type="file"]').setInputFiles(pdf(name));
        await expect(result.locator('#result-heading')).toHaveText(`Reading of ${name}`);
        await result.getByRole('button', { name: 'Save to history' }).click();
        await result.getByLabel(/Document name/).fill('Quarterly report with a long name that has to wrap on a phone screen');
        if (name === 'report-v1.pdf') await audit('result, the save form');
        await result.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(result.locator('.save [role="status"]')).toHaveText(/^Saved to /);
      }
      await audit('result, Transcript');
      for (const tab of ['Differences (1)', 'veraPDF', 'Not covered']) {
        await result.getByRole('tab', { name: tab, exact: true }).click();
        await audit(`result, ${tab}`);
      }
      const history = page.locator('details.history');
      await history.locator('summary').click();
      await expect(history.getByRole('button', { name: /^Quarterly report/ })).toBeVisible();
      await audit('documents');
      await history.getByRole('button', { name: /^Quarterly report/ }).click();
      await expect(history.locator('.runs > li')).toHaveCount(2);
      await page.evaluate(() => document.querySelectorAll('.document details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
      await audit('document, runs, rename and delete open');
      for (const box of await history.locator('.compare-pick').all()) await box.check();
      await history.getByRole('button', { name: 'Compare the two chosen runs' }).click();
      await expect(history.locator('.comparison h5').first()).toHaveText('New (1)');
      await audit('document, comparison');
      const keys = page.locator('details.keys');
      await keys.locator('summary').click();
      await expect(keys.locator('.key-list')).toHaveText('No API keys yet.');
      await audit('keys, empty');
      await keys.getByLabel(/Label for a new key/).fill('docs-site repo');
      await keys.getByRole('button', { name: 'Create key' }).click();
      await expect(keys.locator('.new-key input')).toHaveValue(/^hac_/);
      await audit('keys, a new key shown once');
      await page.locator('details.data summary').click();
      await audit('your data');
      await page.getByRole('button', { name: /ann@example\.com/ }).click();
      await page.evaluate(() => document.querySelectorAll('.hw-account-delete').forEach((d) => ((d as HTMLDetailsElement).open = true)));
      await audit('the account panel, "Delete my account" open');
      expect(issues).toEqual([]);
    });
  }
}

test('AC-72: the main flow by keyboard alone: sign in, upload, result, Differences, save', async ({ page }) => {
  await useFakes(page, fakeSupabase(), fakeHub(['no-alt']));
  await page.goto('/');
  test.setTimeout(120_000);
  // Tab until the focus is on (or in) the target; the target is found afresh at each step, since the sign-in
  // panel draws its steps anew. On failure, says where the focus was.
  const tabTo = async (target: import('@playwright/test').Locator, most = 80) => {
    for (let i = 0; i < most; i++) {
      const handle = await target.elementHandle({ timeout: 5_000 }).catch(() => null);
      if (handle && (await handle.evaluate((e) => e === document.activeElement || e.contains(document.activeElement)))) return;
      await page.keyboard.press('Tab');
    }
    const at = await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.className} ${document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.slice(0, 40)}`);
    throw new Error(`Tab never reached ${String(target)}; the focus is on ${at}`);
  };
  // Types into the focused field by keys. The template's panel draws itself again when the sign-in library's
  // first event comes late (a loaded machine), and keys typed before that land in the old field: then the field
  // is selected by keys and typed again (Suggestions for Manager, milestone 7).
  // The redraw can also come after the second try (seen on CI for 05e8e5e: the code box empty again), so it tries
  // up to three times, each time finding the field afresh by Tab.
  const typeInto = async (field: import('@playwright/test').Locator, text: string) => {
    await page.keyboard.type(text);
    for (let tries = 0; (await field.inputValue()) !== text; tries++) {
      if (tries === 3) await expect(field).toHaveValue(text);
      await tabTo(field);
      await page.keyboard.press('ControlOrMeta+A');
      // One input event for the whole text (as a paste or an on-screen keyboard's suggestion would give), so a
      // redraw between keys cannot split it (seen on CI for 2220820: "123456" retyped left "6").
      await page.keyboard.insertText(text);
      await expect(field).toHaveValue(text, { timeout: 2_000 }).catch(() => undefined);
    }
  };
  // Sign in: the "Email code" button, the email, the code, all by keys.
  await tabTo(page.getByRole('button', { name: 'Email code' }));
  await page.keyboard.press('Enter');
  const email = page.getByRole('textbox', { name: 'Email for a sign-in code' });
  await tabTo(email);
  await typeInto(email, ANN.email);
  await page.keyboard.press('Enter');
  // The panel moves the focus to the code box once the code is sent.
  await expect(page.getByLabel('Sign-in code')).toBeFocused({ timeout: 15_000 });
  await typeInto(page.getByLabel('Sign-in code'), '123456');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /ann@example\.com/ })).toBeVisible();
  // Upload: the file input is reached by Tab; Space opens the chooser.
  const input = page.locator('input[type="file"]');
  await tabTo(input);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Space')]);
  await chooser.setFiles(pdf('keyboard.pdf'));
  const result = page.locator('#result-area .result');
  await expect(result.locator('#result-heading')).toBeFocused();
  await expect(page.locator('#check-status')).toHaveText(/^The check is done\./);
  // Save: Tab on from the heading to "Save to history", Enter, type the name, Enter.
  await tabTo(result.getByRole('button', { name: 'Save to history' }));
  await page.keyboard.press('Enter');
  await expect(result.getByLabel(/Document name/)).toBeFocused();
  await page.keyboard.type('Keyboard report');
  await page.keyboard.press('Enter');
  await expect(result.locator('.save [role="status"]')).toHaveText('Saved to "Keyboard report".');
  // Differences by the arrow key from the selected tab.
  await tabTo(result.locator('#tab-transcript'));
  await page.keyboard.press('ArrowRight');
  await expect(result.getByRole('tab', { name: 'Differences (1)', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(result.locator('#panel-differences')).toBeFocused();
  await expect(result.locator('#panel-differences')).toContainText('Figure with no description (error), page 1');
});

// AC-73 with other fonts: a runner without the local fonts drew the name wider, the bar wrapped and the sign-in
// panel hung off the left edge (CI on 04a5c8e). With a wide fallback font at 320 and 375 px, the bar keeps one row
// and the panel, its field and its button are on the screen.
for (const width of [320, 375]) {
  test(`AC-73: at ${width} px with a wide font, the header keeps one row and the sign-in panel is on the screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await useFakes(page);
    await page.goto('/');
    await page.addStyleTag({ content: 'body, .top-bar h1 { font-family: "DejaVu Sans", Verdana, "Liberation Sans", sans-serif !important; letter-spacing: 0.03em; }' });
    await page.getByRole('button', { name: 'Email code' }).click();
    const bar = (await page.locator('header.top-bar').boundingBox())!;
    const signin = (await page.locator('.hw-signin').boundingBox())!;
    expect(signin.y).toBeLessThan(bar.y + 44);
    for (const sel of ['.hw-signin-panel', '.hw-signin-panel input[type="email"]', '.hw-signin-panel button[type="submit"]']) {
      const r = (await page.locator(sel).boundingBox())!;
      expect(r.x, sel).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, sel).toBeLessThanOrEqual(width);
    }
    expect(await smallControls(page)).toEqual([]);
    await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(ANN.email);
    await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
    await expect(page.getByLabel('Sign-in code')).toBeVisible();
  });
}
