// The short introduction on the main page, for a first-time visitor. The full
// story is on the About page (about.html); test/about.test.ts checks both.

export const ABOUT_HREF = 'about.html';
export const ABOUT_LABEL = 'About Elevator Algorithm Lab';

export const INTRO_SENTENCES: readonly string[] = [
  'A lab for operating-systems students and instructors: write an elevator dispatch policy in JavaScript and run it against traffic in an animated building.',
  'It comes with 6 ready-made policies (FCFS, SSTF, SCAN, LOOK, C-LOOK and Zoned LOOK) and 6 scenarios, and the Disk view draws the same run as a disk head, because disk scheduling is the elevator problem.',
  'To start, pick a scenario and a policy, then press Run.',
  'No sign-in: everything runs and stays in your browser.',
];

/** The introduction block: the sentences, then the link to the About page. */
export function introBlock(doc: Document = document): HTMLElement {
  const box = doc.createElement('div');
  box.className = 'intro';
  const p = doc.createElement('p');
  p.textContent = INTRO_SENTENCES.join(' ') + ' ';
  const a = doc.createElement('a');
  a.href = ABOUT_HREF;
  a.textContent = ABOUT_LABEL;
  p.append(a);
  box.append(p);
  return box;
}
