"""Reference Reidemeister engine for knot diagrams, in the plane or on the sphere.

A diagram with n >= 1 crossings is (theta, outer):
  dart d = 4 * crossing + slot; slots 0..3 run counterclockwise round the crossing;
  slots 0 and 2 are the under strand, 1 and 3 the over strand;
  theta[d] is the dart at the other end of d's edge;
  outer is a dart whose face (the face on its left, walking away from its crossing)
  is the unbounded region.
The diagram with no crossings (a plain circle) is ((), None).

No dependencies. Written for the Tangle to Untie spec; rerun with goeritz.py.
"""

TRIVIAL = ((), None)


def opp(d):
    """The dart straight across the crossing."""
    return d - d % 4 + (d % 4 + 2) % 4


def cw(d):
    return d - d % 4 + (d % 4 - 1) % 4


def ccw(d):
    return d - d % 4 + (d % 4 + 1) % 4


def face_next(theta, d):
    return cw(theta[d])


def face_of(theta, d):
    out = [d]
    x = face_next(theta, d)
    while x != d:
        out.append(x)
        x = face_next(theta, x)
    return out


def faces(theta):
    seen, out = set(), []
    for d in range(len(theta)):
        if d not in seen:
            f = face_of(theta, d)
            seen.update(f)
            out.append(f)
    return out


def size(diagram):
    return len(diagram[0]) // 4


def check(diagram):
    theta, outer = diagram
    if not theta:
        assert outer is None
        return
    n = len(theta) // 4
    assert all(theta[theta[d]] == d and theta[d] != d for d in range(4 * n))
    assert len(faces(theta)) == n + 2, "not a planar map"
    # one component
    d, steps = 0, 0
    while True:
        d = opp(theta[d])
        steps += 1
        if d == 0:
            break
    assert steps == 2 * n, "not a knot"


def from_pd(pd, outer_dart=None):
    """pd: list of 4-tuples, counterclockwise from the incoming under strand."""
    theta = [None] * (4 * len(pd))
    where = {}
    for c, tup in enumerate(pd):
        for s, lab in enumerate(tup):
            d = 4 * c + s
            if lab in where:
                e = where.pop(lab)
                theta[d], theta[e] = e, d
            else:
                where[lab] = d
    assert not where
    return (tuple(theta), 0 if outer_dart is None else outer_dart)


# ---------------------------------------------------------------- removal moves

def _delete(diagram, gone):
    """Delete the crossings in `gone`, joining each strand straight through."""
    theta, outer = diagram
    n = len(theta) // 4
    keep = [c for c in range(n) if c not in gone]
    if not keep:
        return TRIVIAL
    new_index = {c: i for i, c in enumerate(keep)}

    def ren(d):
        return 4 * new_index[d // 4] + d % 4

    new = [None] * (4 * len(keep))
    for c in keep:
        for s in range(4):
            x = 4 * c + s
            y = theta[x]
            while y // 4 in gone:
                y = theta[opp(y)]
            new[ren(x)] = ren(y)
    # The outer region. In the plane the deleted region is never the outer one, so
    # the outer region only grows, and a corner of it at a crossing that stays is
    # still a corner of it.
    for d in face_of(theta, outer):
        if d // 4 not in gone:
            return (tuple(new), ren(d))
    # No corner stays: follow a strand piece of it back to a crossing that does.
    new_outer = None
    for d in face_of(theta, outer):
        x, guard = d, 0
        while x // 4 in gone and guard <= 4 * n:
            x = theta[opp(x)]
            guard += 1
        if x // 4 not in gone:
            new_outer = ren(x)
            break
    assert new_outer is not None
    return (tuple(new), new_outer)


def removals(diagram, plane=True):
    """R1 and R2 moves that lower the count: (kind, dart, result)."""
    theta, outer = diagram
    if not theta:
        return
    out_face = set(face_of(theta, outer)) if plane else set()
    for f in faces(theta):
        if f[0] in out_face:
            continue
        if len(f) == 1:
            yield ("R1-", f[0], _delete(diagram, {f[0] // 4}))
        elif len(f) == 2 and f[0] // 4 != f[1] // 4:
            d = f[0]
            if d % 2 == theta[d] % 2:  # one strand over at both ends
                yield ("R2-", d, _delete(diagram, {f[0] // 4, f[1] // 4}))


# ---------------------------------------------------------------- triangle move

def triangles(diagram, plane=True):
    """Faces where an R3 move is legal."""
    theta, outer = diagram
    if not theta:
        return
    out_face = set(face_of(theta, outer)) if plane else set()
    for f in faces(theta):
        if len(f) != 3 or f[0] in out_face:
            continue
        if len({d // 4 for d in f}) != 3:
            continue
        if all(d % 2 != theta[d] % 2 for d in f):  # cyclic: no strand is on top
            continue
        yield f


def r3(diagram, f):
    theta, outer = diagram
    move = {}
    inner = set()
    for p in f:
        q = theta[p]
        inner.update((p, q))
        move[opp(p)] = q
        move[opp(q)] = p
    new = [None] * len(theta)

    def join(a, b):
        new[a], new[b] = b, a

    for u in range(len(theta)):
        if u in inner:
            continue
        join(move.get(u, u), move.get(theta[u], theta[u]))
    for p in f:
        join(opp(theta[p]), opp(p))
    new_outer = outer
    for u in face_of(theta, outer):
        if u not in inner:
            new_outer = move.get(u, u)
            break
    return (tuple(new), new_outer)


# ---------------------------------------------------------------- adding moves

def kinks(diagram, dart):
    """The four R1 moves that add a crossing on the edge of `dart` (n >= 1; the
    puzzle is over once the circle is reached, so nothing is added to it).

    Yields ((side, first), result): side is the side of the edge the loop is on,
    walking from `dart`; first says whether the strand first passes over or under.
    The order is the variant number of the replay token: 0 left/under,
    1 right/under, 2 left/over, 3 right/over."""
    theta, outer = diagram
    u, v = dart, theta[dart]
    n = len(theta) // 4
    for a in (0, 1):
        for turn in (1, 3):
            b = (a + turn) % 4
            t = list(theta) + [None] * 4
            A, B = 4 * n + a, 4 * n + b
            P, Q = opp(A), opp(B)
            t[u], t[A] = A, u
            t[v], t[B] = B, v
            t[P], t[Q] = Q, P
            side = "left" if turn == 1 else "right"
            yield ((side, "over" if a % 2 else "under"), (tuple(t), outer))


def pokes(diagram, x, y, plane=True):
    """R2 moves that add two crossings: the edge of x is pushed across the edge of y.

    x and y must be different darts of the same face. Yields ((top, outside), result):
    top is "first" (x goes over) or "second"; when that face is the outer one,
    outside says which of its two halves stays unbounded."""
    theta, outer = diagram
    f = face_of(theta, x)
    assert x != y and y in f
    n = len(theta) // 4
    split_outer = outer in f
    x2, y2 = theta[x], theta[y]
    for top in ("first", "second"):
        E, N, W, S = (0, 1, 2, 3) if top == "first" else (3, 0, 1, 2)
        P, Q = 4 * n, 4 * n + 4
        t = list(theta) + [None] * 8
        for a, b in ((x, P + S), (P + N, Q + N), (Q + S, x2),
                     (y, Q + E), (Q + W, P + E), (P + W, y2)):
            t[a], t[b] = b, a
        t = tuple(t)
        check((t, x))
        if split_outer:
            choices = [("near", x), ("far", y)] if plane else [("near", x)]
            for label, o in choices:
                yield ((top, label), (t, o))
        else:
            yield ((top, None), (t, outer))  # the outer face is untouched


def increases(diagram, cap, plane=True):
    theta, outer = diagram
    if not theta:
        return
    n = len(theta) // 4
    if n + 1 <= cap:
        for d in range(len(theta)):
            if d < theta[d]:
                for info, res in kinks(diagram, d):
                    yield ("R1+", d, info, res)
    if n + 2 <= cap:
        for f in faces(theta):
            for i, x in enumerate(f):
                for y in f[i + 1:]:
                    for info, res in pokes(diagram, x, y, plane):
                        yield ("R2+", (x, y), info, res)


def moves(diagram, cap, plane=True):
    """Every move whose result has at most `cap` crossings."""
    for kind, d, res in removals(diagram, plane):
        yield (kind, d, None, res)
    for f in triangles(diagram, plane):
        yield ("R3", tuple(f), None, r3(diagram, f))
    yield from increases(diagram, cap, plane)


# ---------------------------------------------------------------- replay tokens
# A move as text (SPEC.md section 5). d, x, y are dart numbers in base 36.
#   u<d>          undo the kink whose one-corner region starts at d        (R1-)
#   p<d>          pull apart the two-corner region holding dart d          (R2-)
#   s<d>          slide in the triangle holding dart d                     (R3)
#   t<d>.<v>      twist: a kink on the edge of d, variant v of kinks()     (R1+)
#   k<x>.<y>.<v>  poke: push x's edge across y's edge; v = 0 or 1 (x over
#                 or under), plus 2 when the outer region is split and the
#                 half next to y stays outside                             (R2+)
# For a region, d is the smallest dart of the region; for an edge, the smaller end.

def base36(n):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    return digits[n] if n < 36 else base36(n // 36) + digits[n % 36]


def token(move):
    kind, where, info, _ = move
    if kind == "R1-":
        return "u" + base36(where)
    if kind == "R2-":
        return "p" + base36(where)  # the first dart of a region in faces() is its smallest
    if kind == "R3":
        return "s" + base36(min(where))
    if kind == "R1+":
        side, first = info
        return "t%s.%d" % (base36(where), (side == "right") + 2 * (first == "over"))
    x, y = where
    top, outside = info
    return "k%s.%s.%d" % (base36(x), base36(y), (top == "second") + 2 * (outside == "far"))


def apply(diagram, text, cap=14):
    """The diagram after one token; ValueError when the move is not legal."""
    for move in moves(diagram, cap, True):
        if token(move) == text:
            return move[3]
    raise ValueError("illegal move %r" % text)


# ---------------------------------------------------------------- canonical key

def key(diagram, plane=True):
    """Same key exactly when two diagrams agree up to isotopy of the plane (or sphere)."""
    theta, outer = diagram
    if not theta:
        return b""
    n = len(theta) // 4
    out_face = set(face_of(theta, outer)) if plane else set()
    if plane:
        starts = sorted(out_face)
    else:
        fs = faces(theta)
        low = min(len(f) for f in fs)
        starts = [d for f in fs if len(f) == low for d in f]
    best = None
    for d0 in starts:
        entry = [d0]
        label = {d0 // 4: 0}
        code = bytearray([d0 % 2])
        i = 0
        while i < len(entry):
            d = entry[i]
            for _ in range(4):
                p = theta[d]
                c = p // 4
                j = label.get(c)
                if j is None:
                    j = label[c] = len(entry)
                    entry.append(p)
                code.append(j * 8 + ((p - entry[j]) % 4) * 2 + (p % 2 == 0))
                if plane:
                    code.append(d in out_face)
                d = ccw(d)
            i += 1
        assert len(entry) == n
        b = bytes(code)
        if best is None or b < best:
            best = b
    return best
