/**
 * The six samples (AC-2), each a layer text file in this folder. "Letter F"
 * is AC-10's chiral fixture: an F lying flat with a tower at one end, so a
 * mirror image of it is a different model and cannot pass unseen. "Floating
 * bit" is made to show a fault.
 */
import pyramid from './pyramid.txt?raw';
import arch from './arch.txt?raw';
import mushroom from './mushroom.txt?raw';
import tower from './tower-with-a-window.txt?raw';
import floating from './floating-bit.txt?raw';
import letterF from './letter-f.txt?raw';

export interface Sample {
  /** The file's name without `.txt`, also the route `#/sample/<id>` (M6). */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly text: string;
}

export const SAMPLES: readonly Sample[] = [
  { id: 'pyramid', name: 'Pyramid', description: 'Four layers, each one stud in from the one below.', text: pyramid },
  { id: 'arch', name: 'Arch', description: 'Two pillars and a lintel two layers thick.', text: arch },
  { id: 'mushroom', name: 'Mushroom', description: 'A white stem under a red cap with white spots: two colours.', text: mushroom },
  { id: 'tower-with-a-window', name: 'Tower with a window', description: 'A hollow tower with an opening in its south wall.', text: tower },
  { id: 'floating-bit', name: 'Floating bit', description: 'Made to show a fault: one block floats in the air.', text: floating },
  { id: 'letter-f', name: 'Letter F', description: 'An F lying flat, with a tower at the end of its top bar.', text: letterF },
];

export function sampleNamed(name: string): Sample | undefined {
  return SAMPLES.find((s) => s.name === name);
}
