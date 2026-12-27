"""Writes the fixtures the TypeScript engine and drawing are tested against (SPEC.md AC-5).

Run from the app folder:  python3 -B scripts/make-fixtures.py
Needs only Python 3 and the two reference files in scripts/reference/, which are
copies of hintwise-workflow projects/tangle-to-untie/spec/research/engine.py and
draw.py at commit 2a6b9a4 (their sha256 are written into the fixtures' heads).
CI reads only the JSON this writes; it never runs Python.

test/fixtures/engine.json: the positions along the 18-move way, along the line
whose last move p2 used to put the outer region in the wrong place, and 30
seeded random positions of at most 14 crossings; for each, every legal move
(cap 14) as its replay token and its result's canonical key in hex, in the
order engine.moves() gives them.

test/fixtures/draw.json: draw.layout() of the same positions and of the widest
drawing found (draw.SPIRAL): the points, the chains and the step-4 rectangle of
each inner region.
"""
import hashlib
import json
import os
import random
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "reference"))
# draw.py imports goeritz (which needs regina) for its pictures and its main();
# layout() needs only engine.py, so a stand-in module is enough here.
sys.modules["goeritz"] = types.ModuleType("goeritz")

import engine as E  # noqa: E402
import draw as D  # noqa: E402

COMMIT = "2a6b9a4"
START = ((17, 4, 7, 43, 1, 8, 11, 2, 5, 12, 15, 6, 9, 16, 40, 10, 13, 0, 23, 22, 34, 25,
          19, 18, 39, 21, 29, 28, 27, 26, 33, 32, 31, 30, 20, 36, 35, 42, 41, 24, 14, 38,
          37, 3), 3)
WAY = "tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0"
EXAMPLE = "tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-s5-p2"
CAP = 14


def sha(name):
    with open(os.path.join(HERE, "reference", name), "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def along(text):
    out, d = [START], START
    for step in text.split("-"):
        d = E.apply(d, step, CAP)
        out.append(d)
    return out


def walk(count, seed):
    """goeritz.py's walk_diagrams: a kind of move at random, then a move of that kind."""
    rng = random.Random(seed)
    d, out = START, []
    while len(out) < count:
        options = list(E.moves(d, CAP, True))
        kinds = sorted({m[0] for m in options})
        kind = rng.choice(kinds)
        d = rng.choice([m for m in options if m[0] == kind])[3]
        if not d[0]:
            d = START
        out.append(d)
    return out


def entry(name, d):
    theta, outer = d
    return {
        "name": name,
        "theta": list(theta),
        "outer": outer,
        "moves": [[E.token(m), E.key(m[3], True).hex()] for m in E.moves(d, CAP, True)],
    }


def drawn(name, d):
    points, chains, rects = D.layout(d, True)
    return {
        "name": name,
        "theta": list(d[0]),
        "outer": d[1],
        "points": [[int(p.real), int(p.imag)] for _, p in sorted(points.items())],
        "chains": {str(k): v for k, v in sorted(chains.items())},
        "rects": {str(r): [int(lo.real), int(lo.imag), int(hi.real), int(hi.imag)]
                  for r, (lo, hi) in sorted(rects.items())},
    }


def main():
    way = along(WAY)
    example = along(EXAMPLE)
    rand = walk(3000, seed=7)[99::100]
    positions = ([("way %d" % i, d) for i, d in enumerate(way) if d[0]]
                 + [("example %d" % i, d) for i, d in enumerate(example) if i >= 15]
                 + [("random %d" % i, d) for i, d in enumerate(rand)])
    head = {
        "made": "python3 scripts/make-fixtures.py, from scripts/reference/engine.py and draw.py:"
                " copies of hintwise-workflow projects/tangle-to-untie/spec/research/ at commit %s" % COMMIT,
        "engine_sha256": sha("engine.py"),
        "draw_sha256": sha("draw.py"),
        "cap": CAP,
        "way": WAY,
        "example": EXAMPLE,
    }
    engine = dict(head, positions=[entry(n, d) for n, d in positions])
    spiral = START
    for step in D.SPIRAL.split("-"):
        spiral = E.apply(spiral, step)
    draw = dict(head, spiral=D.SPIRAL,
                drawings=[drawn(n, d) for n, d in positions + [("spiral", spiral)]])
    out = os.path.join(HERE, "..", "test", "fixtures")
    os.makedirs(out, exist_ok=True)
    for name, data in (("engine.json", engine), ("draw.json", draw)):
        with open(os.path.join(out, name), "w") as f:
            json.dump(data, f, separators=(",", ":"))
            f.write("\n")
    print("positions %d (sizes %s); moves %d" % (
        len(positions), sorted({E.size(d) for _, d in positions}),
        sum(len(p["moves"]) for p in engine["positions"])))


if __name__ == "__main__":
    main()
