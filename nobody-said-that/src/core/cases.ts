/**
 * The book of cases, from `src/data/cases.json` (SPEC section 5: public by design). Milestone 1 ships cases 01, 07
 * and 13, the fixtures of SPEC section 3; the file already has its final shape (chapters, then cases).
 */
import data from '../data/cases.json';
import { complete } from './model';

export interface Chapter {
  number: number;
  title: string;
}

export interface Case {
  /** Two digits, "01" to "24". */
  id: string;
  chapter: number;
  /** The two words the AI is asked to finish. */
  start: string;
  /** The notebook, top first; every line is true. */
  lines: string[];
  /** The fewest lines to cross out (equal to the solver's answer; a test checks it). */
  best: number;
  /** One sentence that says why the first sentence was false. */
  why: string;
}

export interface CaseBook {
  chapters: Chapter[];
  cases: Case[];
}

export const BOOK: CaseBook = data;

/** The cases in id order. */
export const CASES: readonly Case[] = [...BOOK.cases].sort((a, b) => a.id.localeCompare(b.id));

export function caseById(id: string): Case | undefined {
  return CASES.find((c) => c.id === id);
}

/** The next case in id order that exists; after the last one, the first (AC-8). */
export function nextCase(id: string): Case {
  return CASES.find((c) => c.id > id) ?? CASES[0];
}

/** What the AI says from the whole notebook. */
export function firstSentence(c: Case): string {
  return complete(c.lines, c.start);
}
