/**
 * AC-7's table of chip cases, shared by the replay test (test/chips.test.ts) and the page test (test/app.test.ts),
 * so the chips on screen are checked against the same rows (R1a.1-6).
 */
export interface ChipCase {
  name: string;
  /** Each bet's stake and whether the call was right. */
  bets: [number, boolean][];
  /** The balance shown before each bet (after any loan), and once more for the next bet. */
  before: number[];
  /** Whether the house lends 10 before each bet (and before the next one). */
  loaned: boolean[];
  /** The balance shown with each result: what the bet left, before any loan. */
  afterEach: number[];
  after: number;
}

export const CHIP_CASES: ChipCase[] = [
  { name: 'a right call adds the stake', bets: [[10, true]], before: [100, 110], loaned: [false, false], afterEach: [110], after: 110 },
  { name: 'a wrong call takes it', bets: [[25, false]], before: [100, 75], loaned: [false, false], afterEach: [75], after: 75 },
  { name: '50 right, 50 wrong, 25 right', bets: [[50, true], [50, false], [25, true]], before: [100, 150, 100, 125], loaned: [false, false, false, false], afterEach: [150, 100, 125], after: 125 },
  {
    name: 'two losses of 50 leave 0; the house lends 10 before the next bet, not on the result',
    bets: [[50, false], [50, false]],
    before: [100, 50, 10],
    loaned: [false, false, true],
    afterEach: [50, 0],
    after: 0,
  },
  { name: 'after the loan, a right 10 makes 20', bets: [[50, false], [50, false], [10, true]], before: [100, 50, 10, 20], loaned: [false, false, true, false], afterEach: [50, 0, 20], after: 20 },
  { name: 'a loan, then a loss of 10: 0, lent again', bets: [[50, false], [50, false], [10, false]], before: [100, 50, 10, 10], loaned: [false, false, true, true], afterEach: [50, 0, 0], after: 0 },
  {
    name: '50, 25 and 25 lost: 0, then the loan (walk 2 of the acceptance)',
    bets: [[50, false], [25, false], [25, false], [10, true]],
    before: [100, 50, 25, 10, 20],
    loaned: [false, false, false, true, false],
    afterEach: [50, 25, 0, 20],
    after: 20,
  },
  {
    name: '50, 25, 10 and 10 lost: 5 shows 5, then 10 with the loan before the fifth bet',
    bets: [[50, false], [25, false], [10, false], [10, false], [10, false]],
    before: [100, 50, 25, 15, 10, 10],
    loaned: [false, false, false, false, true, true],
    afterEach: [50, 25, 15, 5, 0],
    after: 0,
  },
  {
    name: 'five losses ending at 0: the fifth result and the day card both 0 (walk 3)',
    bets: [[50, false], [50, false], [10, false], [10, false], [10, false]],
    before: [100, 50, 10, 10, 10, 10],
    loaned: [false, false, true, true, true, true],
    afterEach: [50, 0, 0, 0, 0],
    after: 0,
  },
  {
    name: 'under 10 but not 0: 5 becomes 10',
    bets: [[25, false], [25, false], [25, false], [10, false], [10, false]],
    before: [100, 75, 50, 25, 15, 10],
    loaned: [false, false, false, false, false, true],
    afterEach: [75, 50, 25, 15, 5],
    after: 5,
  },
];
