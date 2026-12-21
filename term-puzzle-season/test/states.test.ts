/** AC-23 and AC-27: the words for a puzzle's and a season's state in the group's zone, and the policy sentences (AC-26). */
import { describe, expect, it } from 'vitest';
import { inputsReadySentence, opensOnSentence, playersSentence, retentionSentence, solvedOnSentence } from '../src/core/messages';
import { NO_POLICY, policySentence } from '../src/core/policy';
import { formatDateInZone, phaseOf, puzzleStateText, seasonStateText } from '../src/core/zones';

const LA = 'America/Los_Angeles';
const p = { open_at: '2026-12-14T17:00:00Z', close_at: '2026-12-15T17:00:00Z' };

describe('state words (AC-23, AC-27)', () => {
  it('a puzzle before, during and after its window', () => {
    expect(puzzleStateText(p, LA, Date.parse('2026-12-14T16:59:59Z'))).toBe('Opens Mon 14 Dec, 09:00 (America/Los_Angeles)');
    expect(puzzleStateText(p, LA, Date.parse('2026-12-14T17:00:00Z'))).toBe('Open until Tue 15 Dec, 09:00 (America/Los_Angeles)');
    expect(puzzleStateText(p, LA, Date.parse('2026-12-15T17:00:00Z'))).toBe('Closed Tue 15 Dec');
    expect(phaseOf(p, Date.parse('2026-12-15T16:59:59Z'))).toBe('open');
    expect(formatDateInZone('2026-12-15T07:00:00Z', 'Asia/Tokyo')).toBe('Tue 15 Dec');
    expect(formatDateInZone('2026-12-15T07:00:00Z', 'Not/AZone')).toBe('Tue 15 Dec');
  });

  it('a season with no puzzles, before, during and after', () => {
    const two = [p, { open_at: '2026-12-15T17:00:00Z', close_at: '2026-12-16T17:00:00Z' }];
    expect(seasonStateText([], LA, 0)).toBe('No puzzles yet.');
    expect(seasonStateText(two, LA, Date.parse('2026-12-01T00:00:00Z'))).toBe('Starts Mon 14 Dec, 09:00 (America/Los_Angeles).');
    expect(seasonStateText(two, LA, Date.parse('2026-12-15T00:00:00Z'))).toBe('Running until Wed 16 Dec, 09:00 (America/Los_Angeles).');
    expect(seasonStateText([...two].reverse(), LA, Date.parse('2026-12-20T00:00:00Z'))).toBe('Ended Wed 16 Dec.');
  });

  it('AC-22 and AC-27: the sentences for inputs, retention, players, opening and a solve', () => {
    expect(inputsReadySentence([{ title: 'A', total: 100 }, { title: 'B', total: 100 }])).toBe('Inputs ready: 100 for each puzzle');
    expect(inputsReadySentence([{ title: 'Lantern Row', total: 100 }, { title: 'Seed Trays', total: 60 }])).toBe('Inputs ready: 100 for Lantern Row, 60 for Seed Trays');
    expect(inputsReadySentence([])).toBe('No library puzzles need inputs.');
    expect(retentionSentence(30)).toBe("Player data is deleted 30 days after the group's last puzzle closes.");
    expect(retentionSentence(1)).toBe("Player data is deleted 1 day after the group's last puzzle closes.");
    expect(playersSentence(1)).toBe('Up to 1 player.');
    expect(opensOnSentence('Mon 14 Dec, 09:00 (America/Los_Angeles)')).toBe('This puzzle opens on Mon 14 Dec, 09:00 (America/Los_Angeles).');
    expect(solvedOnSentence(1, 'Tue 15 Dec, 07:42 (America/Los_Angeles)')).toBe('Stage 1 solved on Tue 15 Dec, 07:42 (America/Los_Angeles).');
  });

  it('AC-26: the three policies and the unset one', () => {
    expect(policySentence('allowed')).toBe('AI help is allowed.');
    expect(policySentence('with_credit')).toBe('AI help is allowed if you say so.');
    expect(policySentence('not_allowed')).toBe('No AI help.');
    expect(policySentence(null)).toBe(NO_POLICY);
    expect(policySentence('other')).toBe('The organiser has not said whether AI help is allowed.');
  });
});
