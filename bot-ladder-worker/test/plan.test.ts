/** AC-50 (the round plan), AC-86 (the cross-ladder budget) and AC-57's rule for a due ladder, in plan.ts. */
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../bot-ladder/src/core/index.ts';
import { ANCHORS, chooseLadders, FAILED_RETRY_MS, isDue, LADDER_MAPS, matchSeed, MATCHES_PER_PAIR, pairsFor, planRound, roundSize, STALE_MS, type DueRow, type RoundEntry } from '../src/plan.ts';

const entry = (i: number): RoundEntry => ({ entry_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, version_id: `v${i}`, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 0, house_key: null, source: 'function onTick() {}' });
const entries = (n: number) => Array.from({ length: n }, (_, i) => entry(i + 1));
const ROUND = '7d1f4b52-63a8-4c38-9c55-0b8f6f1a2e3d';

describe('AC-50: the round plan', () => {
  it('plays every pair on each of the three maps with sides swapped: 6 matches a pair', () => {
    expect(LADDER_MAPS).toEqual(['open-field', 'corridor', 'ore-rush']);
    expect(MATCHES_PER_PAIR).toBe(6);
    const plan = planRound(ROUND, entries(5));
    expect(plan).toHaveLength(10 * 6);
    const pairs = new Map<string, string[]>();
    for (const m of plan) {
      const k = `${m.x.entry_id}|${m.y.entry_id}`;
      pairs.set(k, [...(pairs.get(k) ?? []), `${m.mapId}:${m.xFirst}`]);
      expect(m.x.entry_id < m.y.entry_id).toBe(true);
    }
    expect(pairs.size).toBe(10);
    for (const v of pairs.values()) expect(v.sort()).toEqual(['corridor:false', 'corridor:true', 'open-field:false', 'open-field:true', 'ore-rush:false', 'ore-rush:true']);
  });

  it('derives each seed from the round id, the pair and the map; both sides of a pair on a map share it', () => {
    const plan = planRound(ROUND, entries(4));
    for (const m of plan) expect(m.seed).toBe(matchSeed(ROUND, m.x.entry_id, m.y.entry_id, m.mapId));
    const seeds = new Set(plan.map((m) => m.seed));
    expect(seeds.size).toBe(6 * 3);
    for (const s of seeds) expect(Number.isInteger(s) && s >= 0 && s < 2 ** 31).toBe(true);
    // Another round id, another pair, another map: another seed.
    const [a, b] = [entry(1).entry_id, entry(2).entry_id];
    expect(matchSeed('other-round', a, b, 'corridor')).not.toBe(matchSeed(ROUND, a, b, 'corridor'));
    expect(matchSeed(ROUND, a, entry(3).entry_id, 'corridor')).not.toBe(matchSeed(ROUND, a, b, 'corridor'));
    expect(matchSeed(ROUND, a, b, 'open-field')).not.toBe(matchSeed(ROUND, a, b, 'corridor'));
  });

  it('is identical for the same round id every time, whatever the order of the entries', () => {
    const one = planRound(ROUND, entries(19));
    const two = planRound(ROUND, [...entries(19)].reverse());
    expect(two).toEqual(one);
    expect(JSON.stringify(planRound(ROUND, entries(19)))).toBe(JSON.stringify(one));
  });

  it(`over ${LIMITS.ladder.roundMatchCap} matches (limits.json) it plays a deterministic subset of pairs in which every entry plays at least 6 matches`, () => {
    expect(LIMITS.ladder.roundMatchCap).toBe(300);
    for (const n of [9, 10, 11, 16, 19]) {
      const plan = planRound(ROUND, entries(n));
      const full = ((n * (n - 1)) / 2) * 6;
      expect(plan.length, `${n}`).toBe(Math.min(full, 300));
      expect(plan.length).toBe(roundSize(n));
      const per = new Map<string, number>();
      for (const m of plan) for (const e of [m.x.entry_id, m.y.entry_id]) per.set(e, (per.get(e) ?? 0) + 1);
      expect(per.size, `${n}`).toBe(n);
      for (const c of per.values()) expect(c).toBeGreaterThanOrEqual(6);
      expect(planRound(ROUND, entries(n))).toEqual(plan);
    }
    // Another round id takes another subset.
    const pairsOf = (id: string) => new Set(planRound(id, entries(19)).map((m) => `${m.x.entry_id}|${m.y.entry_id}`));
    expect(pairsOf('another-round')).not.toEqual(pairsOf(ROUND));
  });

  it('a tiny cap still gives every entry a pair (ceil(n / 2) pairs at least), odd and even', () => {
    for (const n of [5, 6, 7, 19]) {
      expect(pairsFor(n, 6)).toBe(Math.ceil(n / 2));
      const plan = planRound(ROUND, entries(n), 6);
      expect(new Set(plan.flatMap((m) => [m.x.entry_id, m.y.entry_id])).size, `${n}`).toBe(n);
      expect(plan.length).toBe(Math.ceil(n / 2) * 6);
    }
  });

  it('R4.2-1: consecutive matches share no entry where the pairs allow (6 entries or more), and no entry plays more than 2 in a row (5 entries); the matches and seeds are the same set as pair by pair', () => {
    const runOf = (plan: ReturnType<typeof planRound>) => {
      let longest = 0;
      let shared = 0;
      const run = new Map<string, number>();
      plan.forEach((m, i) => {
        const ids = [m.x.entry_id, m.y.entry_id];
        for (const k of [...run.keys()]) if (!ids.includes(k)) run.delete(k);
        for (const id of ids) {
          run.set(id, (run.get(id) ?? 0) + 1);
          longest = Math.max(longest, run.get(id)!);
        }
        if (i && ids.some((id) => id === plan[i - 1].x.entry_id || id === plan[i - 1].y.entry_id)) shared++;
      });
      return { longest, shared };
    };
    // The case named: 10 entries, the lowest id's 54 matches no longer one after another.
    expect(runOf(planRound(ROUND, entries(10)))).toEqual({ longest: 1, shared: 0 });
    // Another form: every size a ladder's round can have, uncapped and capped.
    for (const n of [6, 7, 8, 9, 11, 16, 19]) expect(runOf(planRound(ROUND, entries(n))), `${n}`).toEqual({ longest: 1, shared: 0 });
    expect(runOf(planRound(ROUND, entries(5))).longest).toBe(2);
    // The nearest case the old order got right: the same matches with the same seeds, pair by pair on every map and side.
    for (const n of [5, 10, 19]) {
      const plan = planRound(ROUND, entries(n));
      const key = (m: (typeof plan)[number]) => `${m.x.entry_id}|${m.y.entry_id}|${m.mapId}|${m.xFirst}|${m.seed}`;
      const pairs = [...new Set(plan.map((m) => `${m.x.entry_id}|${m.y.entry_id}`))];
      const want = pairs.flatMap((p) => LADDER_MAPS.flatMap((mapId) => [true, false].map((xFirst) => `${p}|${mapId}|${xFirst}|${matchSeed(ROUND, p.split('|')[0], p.split('|')[1], mapId)}`)));
      expect(plan.map(key).sort()).toEqual(want.sort());
    }
  });

  it('has nothing to play for fewer than two entries, and refuses an entry listed twice', () => {
    expect(planRound(ROUND, [])).toEqual([]);
    expect(planRound(ROUND, entries(1))).toEqual([]);
    expect(roundSize(1)).toBe(0);
    expect(() => planRound(ROUND, [entry(1), entry(1)])).toThrow(/twice/);
  });
});

const NOW = Date.parse('2026-12-08T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const row = (id: string, o: Partial<DueRow> = {}): DueRow => ({ ladder_id: id, kind: 'class', non_house_entries: 2, last_change: ago(3_600_000), last_round: null, day_matches: 0, last_round_status: null, ...o });

describe('AC-57: when a ladder is due', () => {
  it('needs two non-house entries; one that never had a round is due once it has two', () => {
    expect(isDue(row('a', { non_house_entries: 1 }), NOW)).toBe(false);
    expect(isDue(row('a', { non_house_entries: 2 }), NOW)).toBe(true);
  });
  it('is due after a change since its last round, or a last round more than 7 days old', () => {
    expect(isDue(row('a', { last_round: ago(7_200_000), last_change: ago(3_600_000), last_round_status: 'done' }), NOW)).toBe(true);
    expect(isDue(row('a', { last_round: ago(3_600_000), last_change: ago(7_200_000), last_round_status: 'done' }), NOW)).toBe(false);
    expect(isDue(row('a', { last_round: ago(STALE_MS + 1), last_change: ago(STALE_MS + 9), last_round_status: 'done' }), NOW)).toBe(true);
    expect(isDue(row('a', { last_round: ago(STALE_MS - 1), last_change: null, last_round_status: 'done' }), NOW)).toBe(false);
  });
  it('is not due while its round runs; a failed round makes it due an hour after that round started (AC-55)', () => {
    expect(isDue(row('a', { last_round: ago(60_000), last_change: ago(3_600_000), last_round_status: 'running' }), NOW)).toBe(false);
    expect(isDue(row('a', { last_round: ago(FAILED_RETRY_MS - 1), last_change: ago(9e6), last_round_status: 'failed' }), NOW)).toBe(false);
    expect(isDue(row('a', { last_round: ago(FAILED_RETRY_MS), last_change: ago(9e6), last_round_status: 'failed' }), NOW)).toBe(true);
  });
});

describe('AC-86: the cross-ladder budget', () => {
  it(`is ${LIMITS.ladder.dailyMatchBudget} ladder matches a UTC day, in limits.json`, () => {
    expect(LIMITS.ladder.dailyMatchBudget).toBe(600);
  });

  it('given 30 ladders, spends the budget on the two public ladders first, then class ladders by oldest change, never on one that is not due', () => {
    const rows: DueRow[] = [
      row('pub-human', { kind: 'public', non_house_entries: 3, last_change: ago(60_000) }),
      row('pub-agent', { kind: 'public', non_house_entries: 2, last_change: ago(30_000) }),
    ];
    // 28 class ladders of 2 entries (5 with the anchors: 60 matches a round), changed 1 to 28 hours ago; every
    // fourth is not due (its last round came after its change).
    for (let i = 1; i <= 28; i++) rows.push(row(`class-${String(i).padStart(2, '0')}`, { last_change: ago(i * 3_600_000), last_round: i % 4 === 0 ? ago(i * 3_600_000 - 60_000) : null, last_round_status: i % 4 === 0 ? 'done' : null }));
    const shuffled = [...rows].sort((a, b) => (a.ladder_id.split('').reverse().join('') < b.ladder_id.split('').reverse().join('') ? -1 : 1));
    const chosen = chooseLadders(shuffled, NOW);
    // The public ones (6 and 5 entries with the anchors: 90 and 60), then class ladders, oldest change first.
    expect(chosen.slice(0, 2)).toEqual([{ ladderId: 'pub-human', size: 90 }, { ladderId: 'pub-agent', size: 60 }]);
    const classes = chosen.slice(2).map((c) => c.ladderId);
    const dueClasses = rows.slice(2).filter((r) => isDue(r, NOW)).map((r) => r.ladder_id).sort().reverse();
    expect(classes).toEqual(dueClasses.slice(0, classes.length));
    expect(classes.every((c) => Number(c.slice(-2)) % 4 !== 0)).toBe(true);
    // 600 - 150 = 450: seven class ladders of 60.
    expect(classes).toHaveLength(7);
    expect(chosen.reduce((s, c) => s + c.size, 0)).toBeLessThanOrEqual(600);
  });

  it('counts what the day has spent already, skips a round that does not fit and takes a smaller one after it', () => {
    const rows = [row('pub-human', { kind: 'public', non_house_entries: 16, day_matches: 400 }), row('small', { non_house_entries: 2, last_change: ago(9e6) })];
    // The public ladder's round (300 matches) does not fit in the 200 left; the class ladder's 60 does.
    expect(chooseLadders(rows, NOW)).toEqual([{ ladderId: 'small', size: 60 }]);
    expect(chooseLadders([row('x', { day_matches: 600 })], NOW)).toEqual([]);
    expect(roundSize(2 + ANCHORS)).toBe(60);
  });
});
