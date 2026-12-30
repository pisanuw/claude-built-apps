"""Research: can a plain best-first search give a hint from any position a player reaches?

150 seeded positions from a player who mostly takes a lit move when there is one and
otherwise makes any move (up to 14 crossings). From each, search for the circle
without going above max(12, crossings now), at most 60,000 diagrams.
Run:  python hints.py > hint-output.txt      (needs engine.py and goeritz.py)
"""
import random

import engine as E
import goeritz as G

start = G.goeritz()
rng = random.Random(5)
seen_counts, lengths, failed = [], [], 0
for _ in range(150):
    d = start
    for _ in range(rng.randrange(1, 30)):
        options = list(E.moves(d, 14, True))
        lit = [m for m in options if m[0] in ("R1-", "R2-", "R3")]
        if lit and rng.random() < 0.8:
            options = lit
        d = rng.choice(options)[3]
        if not d[0]:
            d = start
    path, seen = G.search(d, max(12, E.size(d)), True, greedy=True, limit=60_000)
    seen_counts.append(seen)
    if path is None:
        failed += 1
    else:
        lengths.append(len(path))
seen_counts.sort()
lengths.sort()
print("positions", len(seen_counts), "no way found", failed)
print("diagrams looked at: median", seen_counts[75], "95th percentile", seen_counts[142],
      "most", seen_counts[-1])
print("moves in the way found: median", lengths[len(lengths) // 2], "most", lengths[-1])
