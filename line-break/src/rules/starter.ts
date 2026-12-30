/**
 * The greedy starter rule shown on `#/rules` the first time and by "Reset to the starter" (AC-63, AC-65): section 3's
 * greedy setting written in the rule language. test/rules.test.ts checks that it sets each paragraph exactly as
 * src/core/penalties.ts `greedy` does.
 */
export const STARTER_RULE = `// Greedy: fill each line as full as it will go, then start the next.
// p.n is the paragraph's end; p.line(i, j) is the line from position i to j.
function breakLines(p) {
  const breaks = [];
  let start = 0;
  // Until the rest fits on one line at its natural width:
  while (p.line(start, p.n).width > p.width) {
    let end = -1;
    for (let j = start + 1; j < p.n; j++) {
      const line = p.line(start, j);
      if (line.width <= p.width) {
        end = j;
      } else if (!line.hyphen) {
        break;
      }
    }
    if (end < 0) {
      return breaks;
    }
    breaks.push(end);
    start = end;
  }
  return breaks;
}
`;
