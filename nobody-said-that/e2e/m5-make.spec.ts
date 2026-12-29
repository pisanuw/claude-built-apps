import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Milestone 5's steps on `#/make`, in the build without Supabase env: AC-52 (the answer to a choice wholly in view,
 * with no scroll by the player, the focus on the sentence pressed), AC-53 (a polite region on the page before the press
 * changes at every choice), AC-54 ("Show me an example" keeps the player's lines).
 */

const PENGUINS = ['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins lay eggs.'];
/** 16 lines with 13 listed sentences, the last of them "Too tangled to share" (CR-6 measured such a list). */
const SIXTEEN = [
  'Penguins are birds that swim in cold seas.',
  'Owls are birds that fly at night.',
  'Swifts are birds that fly for months.',
  'Bats are mammals that fly at night.',
  'Whales are mammals that swim in deep seas.',
  'Seals are mammals that swim in cold seas.',
  'Sharks are fish that swim in warm seas.',
  'Trout are fish that live in rivers.',
  'Frogs are animals that live in ponds.',
  'Ducks are birds that swim in ponds.',
  'Moths are insects that fly at night.',
  'Bees are insects that make honey.',
  'Ants are insects that live in groups.',
  'Wolves are mammals that live in packs.',
  'Crows are birds that eat seeds.',
  'Geese are birds that fly south in winter.',
];

const main = (page: Page) => page.locator('main#app');
const box = (page: Page) => main(page).getByLabel('Your notebook, one sentence a line');
const untold = (page: Page) => main(page).getByTestId('untold').locator('button.untold-item');
const example = (page: Page) => main(page).getByRole('button', { name: 'Show me an example', exact: true });

async function wholly(page: Page, target: Locator, what: string) {
  const b = (await target.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.y, `${what} top`).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height, `${what} bottom`).toBeLessThanOrEqual(vp.height);
}

/** Scrolls only as far as needed to see `target` wholly, as a player does before pressing it. */
async function scrollJustToSee(target: Locator) {
  await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight) window.scrollBy(0, Math.ceil(r.bottom - window.innerHeight) + 1);
    else if (r.top < 0) window.scrollBy(0, Math.floor(r.top) - 1);
  });
}

for (const vp of [
  { width: 375, height: 667 },
  { width: 1366, height: 657 },
]) {
  test.describe(`AC-52 at ${vp.width} by ${vp.height}`, () => {
    test.use({ viewport: vp });

    for (const [name, fill] of [
      ['the example', async (page: Page) => example(page).click()],
      ['a 16-line notebook', async (page: Page) => box(page).fill(SIXTEEN.join('\n'))],
    ] as const) {
      test(`${name}: the first and then the last sentence, pressed where they are, show their answer in view`, async ({ page }) => {
        await page.goto('/#/make');
        await fill(page);
        const count = await untold(page).count();
        expect(count).toBeGreaterThanOrEqual(2);
        for (const i of [0, count - 1]) {
          const sentence = untold(page).nth(i);
          await scrollJustToSee(sentence);
          await wholly(page, sentence, `sentence ${i + 1}`);
          await sentence.click();
          const fewest = main(page).getByTestId('fewest');
          await expect(fewest).toHaveText(/^(Fewest lines to cross out: [1-4]\.|Too tangled to share: it takes more than 4 lines\.)$/);
          await wholly(page, fewest, `answer to sentence ${i + 1}`);
          const link = main(page).getByRole('button', { name: 'Make a link', exact: true });
          if ((await fewest.textContent())!.startsWith('Fewest')) await wholly(page, link, `"Make a link" for sentence ${i + 1}`);
          else await expect(link).toBeHidden();
          await expect(sentence).toBeFocused();
        }
        if (name === 'a 16-line notebook') await expect(main(page).getByTestId('fewest')).toHaveText('Too tangled to share: it takes more than 4 lines.');
      });
    }
  });
}

test('AC-53: a polite region on the page before the press changes at two choices with the same number', async ({ page }) => {
  await page.goto('/#/make');
  const region = main(page).getByTestId('make-announce');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await expect(region).toHaveText('');
  await box(page).fill(['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Bats are animals that fly at night.', 'Penguins lay eggs.', 'Seals are animals that swim.'].join('\n'));
  const before = await region.textContent();
  await untold(page).nth(0).click();
  await expect(main(page).getByTestId('fewest')).toHaveText('Fewest lines to cross out: 1.');
  const first = await region.textContent();
  expect(first).not.toBe(before);
  expect(first).toBe('Chosen: Owls are birds that swim. Fewest lines to cross out: 1.');
  await untold(page).nth(1).click();
  await expect(main(page).getByTestId('fewest')).toHaveText('Fewest lines to cross out: 1.');
  const second = await region.textContent();
  expect(second).not.toBe(first);
  expect(second).toBe('Chosen: Seals are animals that fly at night. Fewest lines to cross out: 1.');
});

test('AC-54: typed lines survive "Show me an example" unless the player says yes; an empty box takes the example', async ({ page }) => {
  await page.goto('/#/make');
  const mine = 'Owls hunt at night.\nBats sleep by day.';
  await box(page).fill(mine);
  await example(page).click();
  await expect(box(page)).toHaveValue(mine);
  await expect(main(page).getByText('Replace your lines with the example?', { exact: true })).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Keep my lines', exact: true })).toBeFocused();
  await main(page).getByRole('button', { name: 'Keep my lines', exact: true }).click();
  await expect(box(page)).toHaveValue(mine);
  await page.reload();
  await expect(box(page)).toHaveValue(mine);
  // The yes.
  await example(page).click();
  await main(page).getByRole('button', { name: 'Replace them', exact: true }).click();
  await expect(box(page)).toHaveValue(PENGUINS.join('\n'));
  // An empty box: no question.
  await box(page).fill('');
  await example(page).click();
  await expect(box(page)).toHaveValue(PENGUINS.join('\n'));
  await expect(main(page).getByTestId('replace-ask')).toBeHidden();
});
