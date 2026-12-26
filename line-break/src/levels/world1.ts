/**
 * World 1: eight paragraphs in monospace (AC-12). Each is in the public domain in the United States and where
 * copyright lasts the author's life plus 70 years: first published in 1930 or earlier, by an author who died in 1955
 * or earlier. Each width was chosen so that the greedy setting goes wrong somewhere you can see, and the gap was
 * measured (test/levels.test.ts): greedy scores at least 1.25 times the optimum on every one.
 *
 * The text is the source's, word for word; `excerpt` says where a passage was cut or joined.
 */
import type { LevelSource } from './types';

export interface World1Def {
  readonly id: string;
  readonly title: string;
  readonly width: number;
  readonly edition: number;
  readonly text: string;
  readonly source: LevelSource;
}

export const WORLD1: readonly World1Def[] = [
  {
    id: 'w1-01',
    title: 'The flowers',
    width: 30,
    edition: 1,
    text: 'Mrs. Dalloway said she would buy the flowers herself. For Lucy had her work cut out for her. The doors would be taken off their hinges; Rumpelmayer’s men were coming.',
    source: { author: 'Virginia Woolf', authorDied: 1941, work: 'Mrs Dalloway', published: 1925, excerpt: 'the opening lines, its first two paragraphs joined' },
  },
  {
    id: 'w1-02',
    title: 'The Time Traveller',
    width: 30,
    edition: 1,
    text: 'The Time Traveller (for so it will be convenient to speak of him) was expounding a recondite matter to us. His grey eyes shone and twinkled, and his usually pale face was flushed and animated.',
    source: { author: 'H. G. Wells', authorDied: 1946, work: 'The Time Machine', published: 1895, excerpt: 'the opening' },
  },
  {
    id: 'w1-03',
    title: 'The best of times',
    width: 26,
    edition: 1,
    text: 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief, it was the epoch of incredulity…',
    source: { author: 'Charles Dickens', authorDied: 1870, work: 'A Tale of Two Cities', published: 1859, excerpt: 'the opening, cut after “incredulity”' },
  },
  {
    id: 'w1-04',
    title: 'The truth, mainly',
    width: 23,
    edition: 1,
    text: 'You don’t know about me without you have read a book by the name of The Adventures of Tom Sawyer; but that ain’t no matter. That book was made by Mr. Mark Twain, and he told the truth, mainly.',
    source: { author: 'Mark Twain', authorDied: 1910, work: 'Adventures of Huckleberry Finn', published: 1884, excerpt: 'the opening' },
  },
  {
    id: 'w1-05',
    title: 'To the woods',
    width: 31,
    edition: 1,
    text: 'I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach, and not, when I came to die, discover that I had not lived.',
    source: { author: 'Henry David Thoreau', authorDied: 1862, work: 'Walden', published: 1854, excerpt: 'from “Where I Lived, and What I Lived For”' },
  },
  {
    id: 'w1-06',
    title: 'Except one',
    width: 31,
    edition: 1,
    text: 'All children, except one, grow up. They soon know that they will grow up, and the way Wendy knew was this. One day when she was two years old she was playing in a garden, and she plucked another flower and ran with it to her mother.',
    source: { author: 'J. M. Barrie', authorDied: 1937, work: 'Peter and Wendy', published: 1911, excerpt: 'the opening' },
  },
  {
    id: 'w1-07',
    title: 'No pictures',
    width: 31,
    edition: 1,
    text: 'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”',
    source: { author: 'Lewis Carroll', authorDied: 1898, work: 'Alice’s Adventures in Wonderland', published: 1865, excerpt: 'the opening paragraph' },
  },
  {
    id: 'w1-08',
    title: 'Snow falling faintly',
    width: 31,
    edition: 1,
    text: 'It lay thickly drifted on the crooked crosses and headstones, on the spears of the little gate, on the barren thorns. His soul swooned slowly as he heard the snow falling faintly through the universe and faintly falling, like the descent of their last end, upon all the living and the dead.',
    source: { author: 'James Joyce', authorDied: 1941, work: 'Dubliners (“The Dead”)', published: 1914, excerpt: 'the last two sentences' },
  },
];
