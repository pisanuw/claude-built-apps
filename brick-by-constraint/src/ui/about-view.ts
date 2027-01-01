/**
 * About, `#/about` (AC-67): how it works, what is stored and what is not, sharing and an admin's block, what stays
 * in this browser, how to delete, and the one disclaimer line of the owner's answer 1a (spec/questions-answered.md).
 *
 * AC-75: the brick kinds, the colours, the limits, the definitions of the check and the keyboard keys are made here
 * from the sources the page itself uses (`kinds.ts`, `palette.ts`, `limits.json`, the key table in `keys.ts`), and a
 * test compares the page with them, so this page cannot drift from what the app does.
 */
import { KINDS } from '../core/kinds';
import { LIMITS, type Limits } from '../core/limits';
import { formatCount } from '../core/model';
import { PALETTE } from '../core/palette';
import { MAX_MODELS } from '../lib/models';
import { el } from './dom';
import { KEY_TABLE, keyWords } from './keys';
import { CHECK } from './states';

/** The owner's answer 1a: the one place the brick maker's name appears (AC-67, AC-74). */
export const DISCLAIMER = 'Not affiliated with, sponsored or endorsed by the LEGO Group.';

/** The page's paragraphs, by section, as plain text (a test reads them). */
export const ABOUT: readonly { heading: string; paragraphs: readonly string[] }[] = [
  {
    heading: 'How it works',
    paragraphs: [
      'Brick by Constraint covers a shape made of cubes with standard bricks, one layer at a time, then checks how the bricks connect, stud to stud, and numbers the steps to build it. Everything is worked out in your browser.',
      CHECK.disclosure,
    ],
  },
  {
    heading: 'What is stored',
    paragraphs: [
      'Signed in, the models you save are stored: each one’s name, its cubes, its bricks and their numbers. So is when you first and last used the app. They are kept in Supabase, in the United States (US East).',
      'Nothing is scanned or sold. Page views are counted without cookies: the count keeps the page, not who you are.',
    ],
  },
  {
    heading: 'Sharing',
    paragraphs: [
      'A model you share can be read by anyone who has its link. There is no list of shared models. "Stop sharing" on My models stops the link.',
      'A HintWise admin can stop every link a person has shared and stop them sharing. That lasts until an admin allows it again. It stays after "Delete all my data", and goes with the account.',
    ],
  },
  {
    heading: 'What stays in this browser',
    paragraphs: [
      'A model you saved, or opened from your account, is shown only while you are signed in.',
      'Work you have not saved stays in this browser for whoever uses it next, so press Start over on a shared computer.',
      '"Delete all my data" deletes what your account keeps, not what this browser keeps: a model you saved or opened stays in this browser, shown only to you, until you press Start over.',
    ],
  },
  {
    heading: 'How to delete',
    paragraphs: [
      'On My models, "Export my data" downloads everything your account keeps, and "Delete all my data" removes your saved models, their links and the record of your visits. Your account stays.',
      '"Delete my account", in the sign-in panel, removes your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, and your sign-in unless another app on the same sign-in still uses it (it tells you). It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.',
    ],
  },
];

/** The four words the README explains too, with the same text (AC-73, AC-75). */
export const WORDS: readonly { word: string; meaning: string }[] = [
  { word: 'LDraw', meaning: 'A free, open file format and parts library for brick models. Free programs such as LeoCAD and LDView open an .ldr file and show the model, its steps and its parts.' },
  { word: 'Voxel', meaning: 'A cube in a 3D grid, like a pixel with depth. MagicaVoxel is a free program for drawing with them, and it saves .vox files.' },
  { word: 'Stud', meaning: 'A round bump on top of a brick. A brick holds to the one below where its underside meets that brick’s studs.' },
  { word: 'Stacked seam', meaning: 'A joint between two bricks that sits right above a joint in the layer below. A wall whose seams stack is weaker, so builders stagger them.' },
];

/** The check's words (SPEC section 4, "Status of a brick"), with the weak join's smallest brick from the limits. */
export function definitions(limits: Pick<Limits, 'weakMinArea'> = LIMITS): readonly { word: string; meaning: string }[] {
  return [
    { word: 'Grounded', meaning: 'On the bottom layer, or on a grounded brick in the layer below.' },
    { word: 'Hung', meaning: 'Not grounded, but part of a piece that is: it holds only by the grip of a brick above it.' },
    { word: 'Floating', meaning: 'In a piece with no brick on the bottom layer: the piece will fall.' },
    { word: 'Weak join', meaning: `A grounded brick of ${limits.weakMinArea} studs or more, above the bottom layer, that stands on just one stud.` },
    { word: 'Stacked seam', meaning: WORDS[3].meaning },
  ];
}

/** The limits the page applies, from `limits.json` and the database's (AC-20). */
export function limitRows(limits: Limits = LIMITS): readonly { what: string; value: string }[] {
  return [
    { what: 'Cells on a side (width, depth, layers)', value: formatCount(limits.maxSide) },
    { what: 'Filled cells in a model', value: formatCount(limits.maxCells) },
    { what: 'A file', value: `${formatCount(limits.maxFileBytes / (1024 * 1024))} MB` },
    { what: 'A picture, pixels on its longer side', value: formatCount(limits.maxPictureSide) },
    { what: 'A .vox model before it is scaled down, cells on a side', value: formatCount(limits.maxVoxSide) },
    { what: 'Filled cells in a .vox file', value: formatCount(limits.maxVoxVoxels) },
    { what: 'Height levels of a picture', value: formatCount(limits.maxLevels) },
    { what: 'Changes Undo keeps', value: formatCount(limits.maxHistory) },
    { what: 'Bricks in one build step', value: formatCount(limits.stepSize) },
    { what: 'Saved models a person may keep', value: formatCount(MAX_MODELS) },
  ];
}

/** The captions of the bricks' and colours' tables, counted from kinds.ts and palette.ts (R6.1-3). */
export function captions(kinds: number = KINDS.length, colours: number = PALETTE.length): { kinds: string; colours: string } {
  return { kinds: `The ${formatCount(kinds)} bricks`, colours: `The ${formatCount(colours)} colours` };
}

const table = (caption: string, heads: readonly string[], rows: readonly (readonly string[])[], cls: string): HTMLElement =>
  el(
    'div',
    { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': caption },
    el(
      'table',
      { class: `about-table ${cls}` },
      el('caption', { text: caption }),
      el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c, i) => (i === 0 ? el('th', { scope: 'row', text: c }) : el('td', { text: c })))))),
    ),
  );

const list = (cls: string, items: readonly { word: string; meaning: string }[]): HTMLElement =>
  el('dl', { class: `about-words ${cls}` }, ...items.flatMap((w) => [el('dt', { text: w.word }), el('dd', { text: w.meaning })]));

export function mountAboutView(): HTMLElement {
  const [first, ...rest] = ABOUT;
  return el(
    'section',
    { id: 'about', class: 'about-screen', 'aria-labelledby': 'about-heading', hidden: true },
    el('h2', { id: 'about-heading', text: 'About Brick by Constraint', tabindex: -1 }),
    el('h3', { text: first.heading }),
    ...first.paragraphs.map((p) => el('p', { text: p })),
    el('h3', { text: 'What the check calls a brick' }),
    list('about-definitions', definitions()),
    el('h3', { text: 'Bricks' }),
    table(captions().kinds, ['Kind', 'Part number', 'Description'], KINDS.map((k) => [k.name, k.part, k.description]), 'about-kinds'),
    el('h3', { text: 'Colours' }),
    table(captions().colours, ['Colour', 'LDraw code', 'In layer text'], PALETTE.map((c) => [c.name, String(c.code), c.char]), 'about-colours'),
    el('h3', { text: 'Limits' }),
    table('What the page accepts', ['What', 'At most'], limitRows().map((r) => [r.what, r.value]), 'about-limits'),
    el('h3', { text: 'Keyboard keys' }),
    table('Keys', ['Where', 'Keys', 'What they do'], KEY_TABLE.map((k) => [k.where, keyWords(k), k.does]), 'about-keys'),
    el('h3', { text: 'Words used' }),
    list('about-glossary', WORDS),
    ...rest.flatMap((s) => [el('h3', { text: s.heading }), ...s.paragraphs.map((p) => el('p', { text: p }))]),
    el('p', { class: 'disclaimer', text: DISCLAIMER }),
  );
}
