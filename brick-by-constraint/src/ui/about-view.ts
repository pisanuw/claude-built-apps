/**
 * About, `#/about` (AC-67): how it works, what is stored and what is not, sharing and an admin's block, what stays
 * in this browser, how to delete, and the one disclaimer line of the owner's answer 1a (spec/questions-answered.md).
 * The tables generated from the sources (kinds, limits, colours, keys) are AC-75's, in M6.
 */
import { CHECK } from './states';
import { el } from './dom';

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
      'Nothing is scanned or sold. Visits are counted without cookies: the count keeps the page, not who you are.',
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
      '"Delete my account", in the sign-in panel, removes your sign-in and what every HintWise app keeps for you.',
    ],
  },
];

export function mountAboutView(): HTMLElement {
  return el(
    'section',
    { id: 'about', class: 'about-screen', 'aria-labelledby': 'about-heading', hidden: true },
    el('h2', { id: 'about-heading', text: 'About Brick by Constraint', tabindex: -1 }),
    ...ABOUT.flatMap((s) => [el('h3', { text: s.heading }), ...s.paragraphs.map((p) => el('p', { text: p }))]),
    el('p', { class: 'disclaimer', text: DISCLAIMER }),
  );
}
