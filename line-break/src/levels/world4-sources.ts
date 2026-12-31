/**
 * World 4's ten paragraphs' titles and sources, for `#/about` (AC-34), which does not load the paragraphs themselves
 * (src/levels/world4.ts). test/world4.test.ts checks that they are the compiled ones.
 */
import type { LevelSource } from './types';

export const WORLD4_SOURCES: readonly { readonly id: string; readonly title: string; readonly source: LevelSource }[] = [
  { id: 'w4-01', title: 'No walk that day', source: { author: 'Charlotte Brontë', authorDied: 1855, work: 'Jane Eyre', published: 1847, excerpt: 'the opening' } },
  { id: 'w4-02', title: 'Two kings, two queens', source: { author: 'Charles Dickens', authorDied: 1870, work: 'A Tale of Two Cities', published: 1859, excerpt: 'the second paragraph of the first chapter' } },
  { id: 'w4-03', title: 'Alone in the woods', source: { author: 'Henry David Thoreau', authorDied: 1862, work: 'Walden', published: 1854, excerpt: 'the opening' } },
  { id: 'w4-04', title: 'A tale from a friend', source: { author: 'Stephen Crane', authorDied: 1900, work: 'The Red Badge of Courage', published: 1895, excerpt: 'the second paragraph of the first chapter' } },
  { id: 'w4-05', title: 'Endless forms', source: { author: 'Charles Darwin', authorDied: 1882, work: 'On the Origin of Species', published: 1859, excerpt: 'the last two sentences' } },
  { id: 'w4-06', title: 'A light in the shed', source: { author: 'Thomas Hardy', authorDied: 1928, work: 'Far from the Madding Crowd', published: 1874, excerpt: 'a paragraph of the second chapter' } },
  { id: 'w4-07', title: 'The family of Dashwood', source: { author: 'Jane Austen', authorDied: 1817, work: 'Sense and Sensibility', published: 1811, excerpt: 'the first four sentences' } },
  { id: 'w4-08', title: 'Two in a bed', source: { author: 'Herman Melville', authorDied: 1891, work: 'Moby-Dick', published: 1851, excerpt: 'a paragraph of the third chapter' } },
  { id: 'w4-09', title: 'Ill fate', source: { author: 'Daniel Defoe', authorDied: 1731, work: 'Robinson Crusoe', published: 1719, excerpt: 'a paragraph of the first chapter' } },
  { id: 'w4-10', title: 'To sea again', source: { author: 'Jonathan Swift', authorDied: 1745, work: 'Gulliver’s Travels', published: 1726, excerpt: 'the third paragraph of the first chapter' } },
];
