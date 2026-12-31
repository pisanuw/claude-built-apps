// The short introduction on the main page, for a first-time visitor. The full
// story is on the About page (about.html); test/about.test.ts checks both.
import { examples } from './core/examples';

export const ABOUT_HREF = 'about.html';
export const ABOUT_LABEL = 'About Type Witness';

export const INTRO_SENTENCES: readonly string[] = [
  'For developers and students learning TypeScript: paste a snippet and watch the real TypeScript compiler work out its types, one expression at a time, each step explained in plain English.',
  `It comes with ${examples.length} examples, from literal types and generics to narrowing and an error traced step by step.`,
  'To start, pick an example (on a first visit the first one is already loaded) and press Play, or step with the arrow buttons.',
  'No sign-in: the compiler runs in your browser and nothing you paste leaves your machine.',
];

/** The introduction as markup for the header: the sentences, then the link to the About page. */
export function introHtml(): string {
  return `<p class="intro">${INTRO_SENTENCES.join(' ')} <a href="${ABOUT_HREF}">${ABOUT_LABEL}</a></p>`;
}
