"""Which Reidemeister moves does Goeritz's diagram allow, and can it be untied?

Run:  python goeritz.py > goeritz-output.txt
      python goeritz.py --shortest      (only the proof that 18 moves is the fewest;
                                         about 7 minutes and 2 to 3 GB of memory)
Needs: regina (pip install regina) for the independent checks; engine.py beside this file.
Takes about a minute. All random choices are seeded.

Sources of the diagram
  [KL]  L. H. Kauffman and S. Lambropoulou, "Hard unknots and collapsing tangles",
        arXiv:math/0601525, Figure 32 ("The Goeritz Hard Unknot"): the classical
        drawing, after Goeritz, Abh. Math. Sem. Univ. Hamburg 10 (1934). Read from
        the figure: PASSES and HEADING below.
  [B]   B. A. Burton et al., "Hard diagrams of the unknot", arXiv:2104.14076,
        Appendix A, Gauss code "Goeritz" (table: 11 crossings, one extra crossing
        needed on the sphere). It is the same diagram as [KL]'s, read from another
        starting point (checked in section 1).
"""
import heapq
import itertools
import random
import sys
from collections import Counter

import regina

import engine as E

# [KL] walked once, starting on the lower-left arc. L0..L3: the four crossings of
# the left twist, left to right; T0, T1 the two top ones; B0, B1 the two bottom
# ones; R0..R2 the three of the right twist. u = passes under, o = over.
PASSES = ("L0u L1o L2u L3o B0u B1o R0o R1u R2o T1u T0o "
          "L0o L1u L2o L3u T0u T1o R0u R1o R2u B1u B0o").split()
# compass heading of each pass in the figure, degrees anticlockwise from east
HEADING = [45, 315, 45, 315, 315, 45, 45, 315, 45, 225, 135,
           315, 45, 315, 45, 45, 315, 315, 45, 315, 135, 225]
NAMES = "L0 L1 L2 L3 B0 B1 R0 R1 R2 T1 T0".split()
OUTER_CROSSINGS = "L0 T0 T1 R2 B1 B0".split()  # corners of the unbounded region
BURTON = "1 -2 3 -4 -5 6 -7 8 -9 -10 11 -1 2 -3 4 -11 10 7 -8 9 -6 5"


def pd_from_figure():
    out = []
    for name in NAMES:
        ks = [k for k, p in enumerate(PASSES) if p[:-1] == name]
        u = next(k for k in ks if PASSES[k][-1] == "u")
        o = next(k for k in ks if k != u)
        ends = []
        for k in (u, o):  # edge k+1 comes in to pass k, edge k+2 leaves it
            ends.append(((HEADING[k] + 180) % 360, k + 1))
            ends.append((HEADING[k], (k + 1) % len(PASSES) + 1))
        start = ends[0][0]  # the incoming under strand, then counterclockwise
        ends.sort(key=lambda e: (e[0] - start) % 360)
        out.append(tuple(label for _, label in ends))
    return out


def gauss_of_figure():
    return " ".join(("" if p[-1] == "o" else "-") + str(NAMES.index(p[:-1]) + 1)
                    for p in PASSES)


def goeritz():
    theta, _ = E.from_pd(pd_from_figure())
    want = {NAMES.index(x) for x in OUTER_CROSSINGS}
    found = [f for f in E.faces(theta) if len(f) == 6 and {d // 4 for d in f} == want]
    assert len(found) == 1
    diagram = (theta, found[0][0])
    E.check(diagram)
    return diagram


def to_pd(diagram):
    """PD code with strand labels 1..2n along the knot (crossing order kept)."""
    theta = diagram[0]
    n = len(theta) // 4
    label = [0] * (4 * n)
    d = 0  # walk the knot, leaving crossing 0 by slot 0
    for i in range(1, 2 * n + 1):
        label[d] = label[theta[d]] = i
        d = E.opp(theta[d])
    return [[label[4 * c + s] for s in range(4)] for c in range(n)], label


def to_regina(diagram):
    """Regina wants slot 0 to be the *incoming* under strand: turn crossings round."""
    pd, _ = to_pd(diagram)
    n = len(pd)
    theta = diagram[0]
    incoming = set()
    d = 0
    for _ in range(2 * n):
        incoming.add(theta[d])
        d = E.opp(theta[d])
    fixed = []
    for c in range(n):
        start = 0 if 4 * c in incoming else 2
        fixed.append([pd[c][(start + k) % 4] for k in range(4)])
    return regina.Link.fromPD(fixed)


def from_regina(link):
    if link.size() == 0:
        return E.TRIVIAL
    return E.from_pd([tuple(t) for t in link.pdData()])


def section(title):
    print("\n## " + title)


# ------------------------------------------------------------------ 1. the diagram

def check_diagram():
    section("1. The diagram")
    pd = pd_from_figure()
    print("PD from [KL] Figure 32:", pd)
    print("Gauss code of that reading:", gauss_of_figure())
    d = goeritz()
    link = regina.Link.fromPD([list(t) for t in pd])
    print("crossings:", link.size(), " components:", link.countComponents())
    print("Regina: complement is a solid torus (unknot):", link.complement().isSolidTorus())
    print("Regina: Jones polynomial:", link.jones())
    print("region sizes (corners):", sorted(len(f) for f in E.faces(d[0])),
          " unbounded region:", len(E.face_of(*d)))
    same = link.knotSig() == regina.Link.fromGauss(gauss_of_figure()).knotSig()
    print("figure PD and figure Gauss code give the same diagram:", same)
    # [B]'s code is [KL]'s read from its 12th passage, with two pairs of labels swapped
    mine = gauss_of_figure().split()
    rename = {5: 11, 11: 5, 6: 10, 10: 6}
    turned = []
    for x in mine[11:] + mine[:11]:
        v = int(x)
        turned.append(str((1 if v > 0 else -1) * rename.get(abs(v), abs(v))))
    print("[KL] read from its 12th passage, with 5 and 11, 6 and 10 renamed, is [B]'s code:",
          " ".join(turned) == BURTON)
    other = regina.Link.fromGauss(BURTON)
    print("[B] and [KL] are the same diagram, not only mirror images (Regina signature"
          " without reflection):", other.knotSig(False) == link.knotSig(False))
    return d


# ------------------------------------------------------------------ 2. start moves

def start_moves(d, name):
    section("2. Every move at the start (%s)" % name)
    for plane in (True, False):
        where = "plane" if plane else "sphere"
        rem = list(E.removals(d, plane))
        tri = list(E.triangles(d, plane))
        adds = list(E.increases(d, 13, plane))
        print("%s: R1 removing %d, R2 removing %d, R3 (keeps the count) %d" % (
            where, sum(m[0] == "R1-" for m in rem), sum(m[0] == "R2-" for m in rem), len(tri)))
        for kind, n in (("R1+", 12), ("R2+", 13)):
            results = [m[3] for m in adds if m[0] == kind]
            assert all(E.size(r) == n for r in results)
            print("%s: %s moves to %d crossings: %d (%d different diagrams)" % (
                where, kind, n, len(results), len({E.key(r, plane) for r in results})))
    link = to_regina(d)
    arcs = [regina.StrandRef(link.crossing(c), s) for c in range(link.size()) for s in (0, 1)]
    print("Regina (sphere), independent check: hasR1 %d, hasR2 %d, hasR3 %d" % (
        sum(link.hasR1(link.crossing(c)) for c in range(link.size())),
        sum(link.hasR2(a) for a in arcs),
        sum(link.hasR3(a, side) for a in arcs for side in (0, 1))))
    lead = Counter()
    for m in E.increases(d, 12, True):
        lead[bool(list(E.triangles(m[3], True)))] += 1
    print("plane: of the %d first kinks, %d open a triangle (R3), %d do not" % (
        sum(lead.values()), lead[True], lead[False]))
    two = [f for f in E.faces(d[0]) if len(f) == 2 and not set(f) & set(E.face_of(*d))]
    beside = {min(x, d[0][x]) for f in two for x in f}  # strands of two-crossing regions
    useful = [m for m in E.increases(d, 12, True) if list(E.triangles(m[3], True))]
    away = [m for m in useful
            if m[1] in beside
            # the two-crossing region gains one corner: the loop is on the other side
            and any(len(E.face_of(m[3][0], x)) == 3 for x in (m[1], d[0][m[1]])
                    if len(E.face_of(d[0], x)) == 2)]
    print("strands beside a region with two crossings: %d; useful first twists: %d, on %d"
          " different strands, all beside such a region with the loop away from it: %s" % (
              len(beside), len(useful), len({m[1] for m in useful}), len(away) == len(useful)))


# ------------------------------------------------------------------ 3. search

def search(start, cap, plane=True, greedy=True, limit=600_000):
    """Best-first search for the circle among diagrams of at most `cap` crossings.

    greedy: fewest crossings first (finds some way quickly).
    not greedy: A* with h = ceil(n/2), which finds a shortest way."""
    k = E.key(start, plane)
    parent, depth = {k: None}, {k: 0}
    tick = itertools.count()
    queue = [((0, 0), next(tick), start, k)]
    while queue:
        _, _, d, k = heapq.heappop(queue)
        if not d[0]:
            path = []
            while parent[k] is not None:
                k, step = parent[k]
                path.append(step)
            return path[::-1], len(depth)
        for move in E.moves(d, cap, plane):
            res = move[3]
            rk = E.key(res, plane)
            if rk not in depth or depth[rk] > depth[k] + 1:
                g = depth[rk] = depth[k] + 1
                parent[rk] = (k, move)
                n = E.size(res)
                priority = (n, g) if greedy else (g + (n + 1) // 2, n)
                heapq.heappush(queue, (priority, next(tick), res, rk))
        if len(depth) > limit:
            break
    return None, len(depth)


def describe(path):
    return " ".join("%s->%d" % (m[0], E.size(m[3])) for m in path)


def searches(d, name):
    section("3. Untying (%s)" % name)
    for plane in (True, False):
        where = "plane" if plane else "sphere"
        path, seen = search(d, 11, plane)
        print("%s, never above 11: %s (diagrams seen: %d)" % (
            where, "untied" if path is not None else "impossible", seen))
        path, seen = search(d, 12, plane)
        assert path is not None
        print("%s, never above 12: untied in %d moves, peak %d (diagrams seen: %d)" % (
            where, len(path), max(E.size(m[3]) for m in path), seen))
        print("   " + describe(path))


# ------------------------------------------------------------------ facts for the page

def lit(diagram):
    """The moves that never raise the count (the ones the app lights up)."""
    for kind, dart, res in E.removals(diagram, True):
        yield (kind, dart, None, res)
    for f in E.triangles(diagram, True):
        yield ("R3", tuple(f), None, E.r3(diagram, f))


def facts(d):
    section("4. The shape of the way down (plane)")
    seen = {E.key(d, True)}
    layer, depth, below = [d], 0, []
    while not below:
        depth += 1
        nxt = []
        for x in layer:
            for m in E.moves(x, 12, True):
                k = E.key(m[3], True)
                if k not in seen:
                    seen.add(k)
                    nxt.append(m[3])
                    if E.size(m[3]) < 11:
                        below.append(m[3])
        layer = nxt
    print("fewest moves to get below 11: %d, ending in %d different diagrams of %s crossings"
          % (depth, len(below), sorted({E.size(x) for x in below})))
    for x in below:
        found, stack = {E.key(x, True): x}, [x]
        while stack:
            for m in lit(stack.pop()):
                k = E.key(m[3], True)
                if k not in found:
                    found[k] = m[3]
                    stack.append(m[3])
        low = min(found.values(), key=E.size)
        wall = list(lit(low))
        print("  from one of them, lit moves alone get down to %d crossings and no further"
              " (%d diagrams); lit moves at that position: %d; region sizes %s"
              % (E.size(low), len(found), len(wall), sorted(len(f) for f in E.faces(low[0]))))
    # [B] H, "-1 2 -3 4 -5 -6 7 -8 9 1 -2 3 -4 -9 6 -7 8 5", the 9-crossing hard unknot
    h = regina.Link.fromGauss("-1 2 -3 4 -5 -6 7 -8 9 1 -2 3 -4 -9 6 -7 8 5")
    mirrored = regina.Link(h)
    mirrored.reflect()
    for x in below:
        found, stack = {E.key(x, True): x}, [x]
        while stack:
            for m in lit(stack.pop()):
                k = E.key(m[3], True)
                if k not in found:
                    found[k] = m[3]
                    stack.append(m[3])
        wall = to_regina(min(found.values(), key=E.size)).knotSig(False)
        print("  the 9-crossing position is [B]'s hard unknot H: %s; its mirror image: %s"
              % (wall == h.knotSig(False), wall == mirrored.knotSig(False)))


# ------------------------------------------------------------------ fixtures for the app

def fixtures(d):
    section("5. Fixtures for the app's tests")
    theta, outer = d
    print("start: theta =", list(theta), "outer =", outer)
    path, _ = search(d, 12, True)
    text = "-".join(E.token(m) for m in path)
    print("an 18-move way, as replay text:", text)
    print("legal moves in the plane along it (cap 14):")
    print("  after  crossings  R1-  R2-  R3  R1+   R2+")
    position = d
    for i, step in enumerate([None] + text.split("-")):
        if step:
            position = E.apply(position, step)
        if not position[0]:
            print("  %5d  %9d  (the circle: the puzzle is solved)" % (i, 0))
            break
        count = Counter(m[0] for m in E.moves(position, 14, True))
        print("  %5d  %9d  %3d  %3d  %2d  %3d  %4d" % (
            i, E.size(position), count["R1-"], count["R2-"], count["R3"],
            count["R1+"], count["R2+"]))
    warm = d
    for step in text.split("-")[:13]:
        warm = E.apply(warm, step)
    print("warm-up (after 13 of those moves): theta =", list(warm[0]), "outer =", warm[1])
    found, succ, stack = {E.key(warm, True): warm}, {}, [warm]
    while stack:
        x = stack.pop()
        k = E.key(x, True)
        succ[k] = []
        for m in lit(x):
            r = E.key(m[3], True)
            succ[k].append(r)
            if r not in found:
                found[r] = m[3]
                stack.append(m[3])
    good = {b""}
    while True:
        more = {k for k, v in succ.items() if k not in good and any(x in good for x in v)}
        if not more:
            break
        good |= more
    layer, moves_needed = [warm], 0
    while all(x[0] for x in layer):
        moves_needed += 1
        layer = [m[3] for x in layer for m in lit(x)]
        layer = list({E.key(x, True): x for x in layer}.values())
    print("warm-up: %d crossings; %d positions reachable by lit moves; circle reachable from"
          " all of them: %s; fewest lit moves: %d" % (
              E.size(warm), len(found), set(found) <= good, moves_needed))


# ------------------------------------------------------------------ the outer region

# a line whose last move, p2, used to move the outer region to the wrong place
EXAMPLE = "tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-s5-p2"


def one_strand_after(diagram, region):
    """True when pulling the region apart leaves its two sides on one strand. The move
    back would push a strand across itself, which the app leaves out."""
    theta = diagram[0]
    gone = {d // 4 for d in region}

    def strand(x):  # the two surviving ends of the strand through dart x
        while x // 4 in gone:
            x = theta[E.opp(x)]
        y = theta[x]
        while y // 4 in gone:
            y = theta[E.opp(y)]
        return frozenset((x, y))

    return strand(region[0]) == strand(region[1])


def outer_checks(d):
    section("7. The outer region after a removal")
    position = d
    for step in EXAMPLE.split("-"):
        position = E.apply(position, step)
    print("example line: %d crossings, outer region with %d corner(s); lit moves: %s" % (
        E.size(position), len(E.face_of(*position)),
        " ".join(sorted(E.token(m) for m in lit(position)))))
    # every region of every sampled position taken in turn as the outer one
    totals = Counter()
    for sample in walk_diagrams(d, 3000, seed=9)[::40]:
        for region in E.faces(sample[0]):
            rooted = (sample[0], region[0])
            key = E.key(rooted, True)
            for kind, dart, res in E.removals(rooted, True):
                if not res[0]:
                    continue
                E.check(res)
                totals["removals"] += 1
                gone = E.face_of(rooted[0], dart)
                if all(x // 4 in {y // 4 for y in gone} for x in E.face_of(*rooted)):
                    totals["no surviving corner"] += 1
                if kind == "R2-" and one_strand_after(rooted, gone):
                    totals["sides join into one strand"] += 1
                    continue
                back = {"R1-": "R1+", "R2-": "R2+"}[kind]
                assert any(m[0] == back and E.key(m[3], True) == key
                           for m in E.increases(res, E.size(rooted), True)), (kind, rooted)
                totals["have a move back"] += 1
    print("every region in turn as the outer one: %d removals, %d of them with no corner of"
          " the outer region left; %d pull-aparts join their two sides into one strand (no"
          " move back, as expected); all other %d have a move back" % (
              totals["removals"], totals["no surviving corner"],
              totals["sides join into one strand"], totals["have a move back"]))


# ------------------------------------------------------------------ 6. the engine

def walk_diagrams(start, count, seed):
    rng = random.Random(seed)
    d, out = start, [start]
    while len(out) < count:
        options = list(E.moves(d, 14, True))
        kinds = sorted({m[0] for m in options})
        kind = rng.choice(kinds)
        d = rng.choice([m for m in options if m[0] == kind])[3]
        if not d[0]:
            d = start
        E.check(d)
        out.append(d)
    return out


def regina_results(diagram):
    """{kind: sphere keys} of every result, computed by Regina."""
    base = to_regina(diagram)
    n = base.size()
    out = {"R1-": set(), "R2-": set(), "R3": set(), "R1+": set(), "R2+": set()}
    arcs = [(c, s) for c in range(n) for s in (0, 1)]

    def run(kind, call):
        link = regina.Link(base)
        ref = lambda c, s: regina.StrandRef(link.crossing(c), s)
        if call(link, ref):
            out[kind].add(E.key(from_regina(link), False))

    for c in range(n):
        run("R1-", lambda link, ref: link.r1(link.crossing(c)))
    for a in arcs:
        run("R2-", lambda link, ref: link.r2(ref(*a)))
        for side in (0, 1):
            run("R3", lambda link, ref: link.r3(ref(*a), side))
            for sign in (1, -1):
                run("R1+", lambda link, ref: link.r1(ref(*a), side, sign))
    for a, b in itertools.permutations(arcs, 2):
        for s in (0, 1):
            for t in (0, 1):
                run("R2+", lambda link, ref: link.r2(ref(*a), s, ref(*b), t))
    return out


def engine_checks(start):
    section("6. The engine checked")
    sample = walk_diagrams(start, 600, seed=1)
    path, _ = search(start, 12, True)
    chosen = sample[::20] + [m[3] for m in path if m[3][0]]
    totals = Counter()
    for d in chosen:
        theirs = regina_results(d)
        ours = {k: set() for k in theirs}
        for m in E.moves(d, E.size(d) + 2, False):
            ours[m[0]].add(E.key(m[3], False))
        for kind in theirs:
            assert ours[kind] == theirs[kind], (kind, len(ours[kind]), len(theirs[kind]))
            totals[kind] += len(ours[kind])
    print("sphere, %d diagrams, random ones and the solution's (%d to %d crossings): engine and Regina give the same"
          " results for every kind of move:" % (
              len(chosen), min(map(E.size, chosen)), max(map(E.size, chosen))), dict(totals))
    # plane: every move must have a move back (tests the unbounded-region bookkeeping)
    back = {"R1-": "R1+", "R1+": "R1-", "R2-": "R2+", "R2+": "R2-", "R3": "R3"}
    rng, tested = random.Random(2), Counter()
    for d in sample[::4]:
        k, n = E.key(d, True), E.size(d)
        options = list(E.moves(d, n + 2, True))
        for m in rng.sample(options, min(12, len(options))):
            res = m[3]
            if not res[0]:
                continue
            if m[0] == "R2-" and one_strand_after(d, E.face_of(d[0], m[1])):
                continue
            E.check(res)
            cap = max(n, E.size(res))
            assert any(x[0] == back[m[0]] and E.key(x[3], True) == k
                       for x in E.moves(res, cap, True)), (m[0], d)
            tested[m[0]] += 1
    print("plane: every sampled move has a move back:", dict(tested))


def shortest():
    d = goeritz()
    path, seen = search(d, 12, True, greedy=False, limit=4_000_000)
    print("A*, plane, never above 12: fewest moves to the circle: %d (diagrams seen: %d)"
          % (len(path), seen))
    print("   " + describe(path))


def main():
    if "--shortest" in sys.argv:
        shortest()
        return
    d = check_diagram()
    start_moves(d, "[KL]")
    searches(d, "[KL]")
    facts(d)
    fixtures(d)
    engine_checks(d)
    outer_checks(d)


if __name__ == "__main__":
    main()
