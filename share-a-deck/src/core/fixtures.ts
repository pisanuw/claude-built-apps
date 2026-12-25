/**
 * The two fixture decks of SPEC section 4: the shared deck `ember777cake` ("Sample class deck", 12 cards) and the deck
 * `zebra2345gem`, hidden by three reports, both owned by the fake signed-in person of the Playwright runs. Plain data
 * with no imports, so the Playwright stand-in (e2e/stand-in.ts) seeds Postgres with the same decks that the build
 * without Supabase env seeds into page memory (src/lib/sharing.ts `seedFixtures`; D-126).
 */
/** The fixture decks' codes (section 4): a shared deck, and one hidden by three reports. */
export const FIXTURE_SHARED = 'ember777cake';
export const FIXTURE_HIDDEN = 'zebra2345gem';
/** The fake signed-in person of the Playwright runs, who owns the fixtures. */
export const FIXTURE_OWNER = '00000000-0000-4000-8000-0000000f1c75';

export const FIXTURE_DECKS: readonly { code: string; title: string; topic: string; cards: { t: string; h?: string }[] }[] = [
  {
    code: FIXTURE_SHARED,
    title: 'Sample class deck',
    topic: 'Classroom things to act out or describe',
    cards: [
      { t: 'Pencil', h: 'You write with it' },
      { t: 'Backpack' },
      { t: 'Whiteboard' },
      { t: 'Ruler', h: 'It measures lines' },
      { t: 'Globe' },
      { t: 'Scissors' },
      { t: 'Calculator' },
      { t: 'Notebook' },
      { t: 'Eraser' },
      { t: 'Recess', h: 'Playtime outside' },
      { t: 'Library' },
      { t: 'Teacher' },
    ],
  },
  {
    code: FIXTURE_HIDDEN,
    title: 'Reported deck',
    topic: '',
    cards: [{ t: 'Apple' }, { t: 'Banana' }, { t: 'Cherry' }, { t: 'Grape' }, { t: 'Lemon' }, { t: 'Mango' }],
  },
];

/** Three reporters' ids for the hidden fixture. */
export const FIXTURE_REPORTERS = ['0f1c7500000000000000000000000001', '0f1c7500000000000000000000000002', '0f1c7500000000000000000000000003'];

