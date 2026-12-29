"""Writes the fixture the TypeScript hint search is tested against (SPEC.md section 5.5; AC-31 to AC-33).

Run from the app folder:  python3 -B scripts/make-hint-fixtures.py     (about 10 to 20 minutes)
Needs only Python 3 and the reference files in scripts/reference/: engine.py,
goeritz.py and hints.py are copies of hintwise-workflow
projects/tangle-to-untie/spec/research/ at commit 2a6b9a4 (their sha256 are
written into the fixture's head). goeritz.py imports regina for its checks; the
search needs only engine.py, so a stand-in module takes regina's place.
CI reads only the JSON this writes; it never runs Python.

test/fixtures/hints.json: the 150 positions of hints.py (the same seed and the
same walk: a player who mostly takes a lit move when there is one), each as the
line of replay tokens that reaches it from the start, with what goeritz.search
finds from it (greedy, never above max(12, crossings now), at most 60,000
diagrams): whether a way was found, its length, and how many diagrams were
looked at. The summary hints.py prints is checked against hint-output.txt; then
the search from the start, and two small limits for AC-33.
"""
import hashlib
import json
import os
import random
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, "reference")
sys.path.insert(0, REF)
sys.modules["regina"] = types.ModuleType("regina")

import engine as E  # noqa: E402
import goeritz as G  # noqa: E402

COMMIT = "2a6b9a4"
OUT = os.path.join(HERE, "..", "test", "fixtures", "hints.json")


def sha(name):
    with open(os.path.join(REF, name), "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def found(d, limit=60_000):
    path, seen = G.search(d, max(12, E.size(d)), True, greedy=True, limit=limit)
    return {"found": path is not None, "length": None if path is None else len(path), "seen": seen}


def main():
    start = G.goeritz()
    # hints.py, step for step, keeping the tokens of the line that reaches each position
    rng = random.Random(5)
    positions = []
    for _ in range(150):
        d, line = start, []
        for _ in range(rng.randrange(1, 30)):
            options = list(E.moves(d, 14, True))
            lit = [m for m in options if m[0] in ("R1-", "R2-", "R3")]
            if lit and rng.random() < 0.8:
                options = lit
            move = rng.choice(options)
            d = move[3]
            line.append(E.token(move))
            if not d[0]:
                d, line = start, []
        entry = {"line": "-".join(line), "crossings": E.size(d)}
        entry.update(found(d))
        positions.append(entry)
        print(len(positions), entry, file=sys.stderr, flush=True)

    seen = sorted(p["seen"] for p in positions)
    lengths = sorted(p["length"] for p in positions if p["found"])
    failed = sum(1 for p in positions if not p["found"])
    summary = [
        "positions %d no way found %d" % (len(seen), failed),
        "diagrams looked at: median %d 95th percentile %d most %d" % (seen[75], seen[142], seen[-1]),
        "moves in the way found: median %d most %d" % (lengths[len(lengths) // 2], lengths[-1]),
    ]
    with open(os.path.join(REF, "hint-output.txt")) as f:
        assert f.read().split("\n")[:3] == summary, summary

    fixture = {
        "made": "python3 -B scripts/make-hint-fixtures.py, from copies of spec/research/ at hintwise-workflow %s" % COMMIT,
        "engine_sha256": sha("engine.py"),
        "goeritz_sha256": sha("goeritz.py"),
        "hints_sha256": sha("hints.py"),
        "summary": summary,
        "start": found(start),
        "small_limits": {str(limit): found(start, limit) for limit in (100, 2_000)},
        "positions": positions,
    }
    with open(OUT, "w") as f:
        json.dump(fixture, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
