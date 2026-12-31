/**
 * Made-up nicknames for class members (AC-69): two words from lists that ship with the app, an adjective and an
 * animal, stored in the database as two numbers from 0 to 63 (SPEC section 5), never as text. A member never types a
 * name: the page offers one at random, with "Another name".
 *
 * The words are kind or neutral, short enough for a phone's table, and none is on the written list of excluded words
 * below (words that can hurt or mock a person: about looks, size, intelligence, mood, colour of skin, or an animal used
 * as an insult). test/m6-core.test.ts checks the lengths, that each list has 64 different words, and the excluded list.
 */

export const ADJECTIVES: readonly string[] = [
  'agile', 'amber', 'apt', 'astute', 'bold', 'brave', 'breezy', 'bright',
  'brisk', 'calm', 'candid', 'careful', 'cheery', 'civil', 'clever', 'cosmic',
  'crisp', 'curious', 'daring', 'dapper', 'deft', 'eager', 'earnest', 'fair',
  'fleet', 'frank', 'friendly', 'gallant', 'gentle', 'glad', 'grand', 'hardy',
  'hearty', 'honest', 'hopeful', 'jaunty', 'jolly', 'jovial', 'keen', 'kind',
  'lively', 'loyal', 'lucky', 'merry', 'mighty', 'modest', 'nimble', 'noble',
  'patient', 'plucky', 'polite', 'proud', 'quick', 'quiet', 'ready', 'sincere',
  'spry', 'steady', 'sturdy', 'sunny', 'swift', 'tidy', 'trusty', 'witty',
];

export const NOUNS: readonly string[] = [
  'alpaca', 'badger', 'beaver', 'bison', 'condor', 'crane', 'dolphin', 'eagle',
  'egret', 'falcon', 'ferret', 'finch', 'gecko', 'gibbon', 'giraffe', 'gull',
  'hare', 'hedgehog', 'heron', 'ibis', 'jackal', 'kestrel', 'kiwi', 'koala',
  'lark', 'lemur', 'leopard', 'llama', 'lynx', 'macaw', 'magpie', 'marmot',
  'marten', 'meerkat', 'moose', 'narwhal', 'newt', 'ocelot', 'okapi', 'orca',
  'osprey', 'otter', 'owl', 'panda', 'parrot', 'pelican', 'penguin', 'petrel',
  'plover', 'puffin', 'quokka', 'raven', 'robin', 'salmon', 'seal', 'sparrow',
  'stork', 'swan', 'tapir', 'tern', 'toucan', 'turtle', 'walrus', 'wren',
];

/**
 * Words never used, whatever list a later edit makes: insults, words about a person's body, mind or mood, colours that
 * can be read as skin, and animals used as insults. The test refuses any of them in either list.
 */
export const EXCLUDED: readonly string[] = [
  // about a person's looks, size, mind or mood
  'bald', 'chubby', 'crazy', 'creepy', 'dim', 'dirty', 'dull', 'dumb', 'fat', 'feeble', 'gross', 'grumpy', 'hairy', 'insane', 'lame',
  'lazy', 'mad', 'moody', 'nasty', 'nerdy', 'odd', 'old', 'plain', 'poor', 'rude', 'sad', 'short', 'sick', 'silly', 'skinny', 'slow',
  'smelly', 'stinky', 'stupid', 'tiny', 'ugly', 'weird', 'wimpy', 'young',
  // words with another meaning about people
  'gay', 'hot', 'naughty', 'sexy', 'straight', 'wild',
  // colours that can be read as skin
  'black', 'brown', 'red', 'white', 'yellow',
  // animals used as insults
  'ape', 'ass', 'bat', 'chicken', 'cow', 'donkey', 'dog', 'goat', 'hog', 'hyena', 'louse', 'monkey', 'mule', 'pig', 'rat', 'shark',
  'skunk', 'slug', 'sloth', 'snake', 'toad', 'turkey', 'vulture', 'weasel', 'worm',
];

/** The longest word either list may hold, so "In class …: <nickname>" fits a phone. */
export const MAX_WORD_LETTERS = 8;

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** "Brave Otter" for the numbers 5 and 41; null for numbers outside the lists. */
export function nicknameOf(adjective: number, noun: number): string | null {
  const a = ADJECTIVES[adjective];
  const n = NOUNS[noun];
  return Number.isInteger(adjective) && Number.isInteger(noun) && a && n ? `${cap(a)} ${cap(n)}` : null;
}

export interface Pair {
  readonly adjective: number;
  readonly noun: number;
}

/** A pair drawn at random (`random` gives a number in [0, 1)), other than any pair in `not`, while one is left. */
export function randomPair(random: () => number = Math.random, not: readonly Pair[] = []): Pair {
  const taken = new Set(not.map((p) => p.adjective * 64 + p.noun));
  for (let i = 0; i < 64; i++) {
    const pair = { adjective: Math.floor(random() * ADJECTIVES.length) % ADJECTIVES.length, noun: Math.floor(random() * NOUNS.length) % NOUNS.length };
    if (!taken.has(pair.adjective * 64 + pair.noun)) return pair;
  }
  // Every draw was taken: the first pair not taken, in order.
  for (let k = 0; k < 64 * 64; k++) if (!taken.has(k)) return { adjective: Math.floor(k / 64), noun: k % 64 };
  return { adjective: 0, noun: 0 };
}
