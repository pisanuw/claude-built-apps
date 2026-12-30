"""Reference drawing: a diagram held only as (theta, outer), drawn on a square grid.

The method is Tamassia's orthogonal layout: the fewest bends by a minimum-cost flow
between the regions, every region then cut into rectangles, and coordinates by
longest path. Every strand runs along grid lines, so two points of the drawing that
do not meet are at least one grid unit apart: a drawing can never collapse into a
cramped knot, however nested the position is. Not app code: the spec's section 5.4
describes it, and this file checks it and writes pictures.

Run:  python draw.py <output folder> > draw-output.txt
Needs engine.py and goeritz.py (and so regina); layout() itself needs only engine.py.

An earlier version drew by circle packing and a force relaxation. It was replaced:
on positions full of kinks the circles shrank to a few billionths of the width.
"""
import multiprocessing
import os
import random
import sys
import time

import engine as E
import goeritz as G


def min_cost_flow(size, arcs, supply):
    """Units of flow on each arc (cost 1, no limit) that meet the supplies."""
    flow, excess = [0] * len(arcs), list(supply)
    while True:
        source = next((u for u in range(size) if excess[u] > 0), None)
        if source is None:
            return flow
        dist, parent = [10 ** 9] * size, [None] * size
        dist[source] = 0
        changed = True
        while changed:  # shortest paths in the residual graph (Bellman-Ford)
            changed = False
            for i, (u, v) in enumerate(arcs):
                if dist[u] + 1 < dist[v]:
                    dist[v], parent[v], changed = dist[u] + 1, (i, 1, u), True
                if flow[i] > 0 and dist[v] - 1 < dist[u]:
                    dist[u], parent[u], changed = dist[v] - 1, (i, -1, v), True
        sink = min((u for u in range(size) if excess[u] < 0), key=lambda u: (dist[u], u))
        x = sink
        while x != source:
            i, way, x = parent[x]
            flow[i] += way
        excess[source] -= 1
        excess[sink] += 1


def onward(adj, v, heading):
    """Leaving v after arriving with this heading, the region kept on the left:
    the next heading and the turn (1 left, 0 straight, -1 right, -2 back)."""
    for turn in (1, 0, -1, -2):
        if (heading + turn) % 4 in adj[v]:
            return (heading + turn) % 4, turn


def walk_region(adj, v, heading, seen):
    region = []
    while (v, heading) not in seen:
        seen.add((v, heading))
        w = adj[v][heading]
        after, turn = onward(adj, w, heading)
        region.append((v, w, heading, turn))
        v, heading = w, after
    return region


def join(adj, a, b, heading):
    adj[a][heading] = b
    adj[b][(heading + 2) % 4] = a


def layout(diagram, rectangles=False):
    """(points, chains). points[v] is a complex number with whole parts; points 0..n-1
    are the crossings, the rest bends. chains[d], for d < theta[d], lists the points
    from dart d to theta[d]. Headings: 0 east, 1 north, 2 west, 3 south.

    With rectangles=True also {region: (low corner, high corner)}: the largest rectangle
    of step 4 inside each region of E.faces(theta) but the outer one."""
    theta, outer = diagram
    n = len(theta) // 4
    regions = E.faces(theta)
    region_of = {d: i for i, f in enumerate(regions) for d in f}
    # 1. bends: a region with k crossings needs 4 - k more left turns than right ones
    #    (-4 - k for the outer region); a flow of one unit between two regions is one bend
    arcs = [(region_of[d], region_of[theta[d]]) for d in range(4 * n)]
    supply = [len(f) - (-4 if i == region_of[outer] else 4) for i, f in enumerate(regions)]
    flow = min_cost_flow(len(regions), arcs, supply)
    left = [flow[theta[d]] - flow[d] for d in range(4 * n)]  # bends to the left, from d
    count, chains = n, {}
    for d in range(4 * n):
        if d < theta[d]:
            bends = list(range(count, count + abs(left[d])))
            count += len(bends)
            chains[d] = [d // 4] + bends + [theta[d] // 4]
    # 2. headings: slot s of crossing c leaves with heading base[c] + s
    adj = {v: {} for v in range(count)}
    base, todo = {0: 0}, [0]
    while todo:
        c = todo.pop()
        for s in range(4):
            d, e = 4 * c + s, theta[4 * c + s]
            path = chains[d] if d in chains else chains[e][::-1]
            heading = (base[c] + s) % 4
            for i in range(len(path) - 1):
                join(adj, path[i], path[i + 1], heading)
                if i < len(path) - 2:
                    heading = (heading + (1 if left[d] > 0 else -1)) % 4
            found = (heading + 2 - e % 4) % 4
            if e // 4 not in base:
                base[e // 4] = found
                todo.append(e // 4)
            assert base[e // 4] == found
    owner = {}  # (a, b): the dart whose strand this piece is, walking from a to b
    for d, chain in chains.items():
        for a, b in zip(chain, chain[1:]):
            owner[a, b], owner[b, a] = d, theta[d]
    # 3. a frame round the drawing, tied to one corner of the outer region
    around = walk_region(adj, outer // 4, (base[outer // 4] + outer % 4) % 4, set())
    corner, heading = next((w, h) for _, w, h, turn in around if turn == -1)
    frame = list(range(count, count + 4))
    tie = count + 4
    fresh = count + 5
    for v in frame + [tie]:
        adj[v] = {}
    for i in range(4):
        join(adj, frame[i], frame[(i + 1) % 4], i)
    side = (heading + 1) % 4
    start = frame[side]
    end = adj[start][side]
    join(adj, start, tie, side)
    join(adj, tie, end, side)
    join(adj, corner, tie, heading)
    # 4. cut every region into rectangles: from a right turn, go straight on to the
    #    first side reached after one net left turn
    while True:
        cut, seen = None, set()
        for v in adj:
            for h in adj[v]:
                if cut or (v, h) in seen:
                    continue
                region = walk_region(adj, v, h, seen)
                if sum(turn for *_, turn in region) != 4:
                    continue  # the outside of the frame
                for i, (_, w, into, turn) in enumerate(region):
                    if turn != -1:
                        continue
                    total = 0
                    for k in range(len(region)):
                        total += region[(i + k) % len(region)][3]
                        if total == 1:
                            cut = (w, into, region[(i + k + 1) % len(region)])
                            break
                    break
        if not cut:
            break
        w, into, (a, b, h, _) = cut
        for x, y in ((a, b), (b, a)):
            if (x, y) in owner:
                owner[x, fresh] = owner[fresh, y] = owner[x, y]
        adj[fresh] = {}
        join(adj, a, fresh, h)
        join(adj, fresh, b, h)
        join(adj, w, fresh, into)
        fresh += 1
    # 5. coordinates: every segment is at least one unit long
    def coordinate(along, across):  # along: the two headings that keep this coordinate
        group = {}
        for v in adj:
            if v not in group:
                group[v], stack = v, [v]
                while stack:
                    x = stack.pop()
                    for h in along:
                        u = adj[x].get(h)
                        if u is not None and u not in group:
                            group[u] = v
                            stack.append(u)
        after = {g: [] for g in set(group.values())}
        waiting = dict.fromkeys(after, 0)
        for v in adj:
            u = adj[v].get(across)
            if u is not None:
                after[group[v]].append(group[u])
                waiting[group[u]] += 1
        value = dict.fromkeys(after, 0)
        ready = [g for g in after if not waiting[g]]
        while ready:
            g = ready.pop()
            for h in after[g]:
                value[h] = max(value[h], value[g] + 1)
                waiting[h] -= 1
                if not waiting[h]:
                    ready.append(h)
        assert not any(waiting.values())
        return {v: value[group[v]] for v in adj}

    x, y = coordinate((1, 3), 0), coordinate((0, 2), 1)
    points = {v: complex(x[v], y[v]) for v in range(count)}
    if not rectangles:
        return points, chains
    # which region each rectangle is in: join rectangles across cuts, then ask a
    # strand piece on the edge of any of them
    cells, cell_of, seen = [], {}, set()
    for v in adj:
        for h in adj[v]:
            if (v, h) not in seen:
                cell = walk_region(adj, v, h, seen)
                if sum(turn for *_, turn in cell) == 4:
                    for a, b, *_ in cell:
                        cell_of[a, b] = len(cells)
                    cells.append(cell)
    group = list(range(len(cells)))

    def find(i):
        while group[i] != i:
            i = group[i]
        return i

    for (a, b), i in cell_of.items():
        if (a, b) not in owner and (b, a) in cell_of:
            group[find(i)] = find(cell_of[b, a])
    region_of_group = {find(i): region_of[owner[a, b]]
                       for (a, b), i in cell_of.items() if (a, b) in owner}
    best = {}
    for i, cell in enumerate(cells):
        region = region_of_group.get(find(i))
        if region is None or region == region_of[outer]:
            continue
        xs, ys = [x[a] for a, *_ in cell], [y[a] for a, *_ in cell]
        area = (max(xs) - min(xs)) * (max(ys) - min(ys))
        if region not in best or area > best[region][0]:
            best[region] = (area, complex(min(xs), min(ys)), complex(max(xs), max(ys)))
    return points, chains, {r: (low, high) for r, (_, low, high) in best.items()}


def side_of(points):
    """The longer side of the drawing, in grid units."""
    xs, ys = [p.real for p in points.values()], [p.imag for p in points.values()]
    return max(max(xs) - min(xs), max(ys) - min(ys))


def fitted(points, turn):
    """Turned by a quarter turns and scaled into the square from -0.5 to 0.5."""
    turned = {v: p * turn for v, p in points.items()}
    xs, ys = [p.real for p in turned.values()], [p.imag for p in turned.values()]
    middle = complex((max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2)
    return {v: (p - middle) / side_of(points) for v, p in turned.items()}


def steady(previous, points, survivors, last_turn):
    """The quarter turn that keeps the surviving crossings nearest their old places;
    survivors: (old number, new number). With fewer than two, keep the last turn."""
    def cost(turn):
        now = fitted(points, turn)
        return sum(abs(now[new] - previous[old]) ** 2 for old, new in survivors)

    turn = last_turn if len(survivors) < 2 else min((1, 1j, -1, -1j), key=cost)
    return turn, fitted(points, turn)


def chain_of(theta, chains, d):
    return chains[d] if d in chains else chains[theta[d]][::-1]


def region_spots(diagram):
    """Where a region's number goes: the middle of its largest step-4 rectangle."""
    return {r: (low + high) / 2 for r, (low, high) in layout(diagram, True)[2].items()}


def strand_spots(diagram):
    """Where a strand's number goes: the middle of its longest segment."""
    points, chains = layout(diagram)
    out = {}
    for d, chain in chains.items():
        a, b = max(zip(chain, chain[1:]), key=lambda s: abs(points[s[1]] - points[s[0]]))
        out[d] = (points[a] + points[b]) / 2
    return out


def svg(diagram, size=343, strands=False):
    theta = diagram[0]
    n = len(theta) // 4
    points, chains = layout(diagram)
    xs, ys = [p.real for p in points.values()], [p.imag for p in points.values()]
    unit = (size - 24) / side_of(points)
    off = complex(size - (max(xs) - min(xs)) * unit, size - (max(ys) - min(ys)) * unit) / 2

    def screen(p):  # SVG's y runs down
        return off + complex((p.real - min(xs)) * unit, (max(ys) - p.imag) * unit)

    at = {v: screen(p) for v, p in points.items()}
    gap = min(7.0, 0.35 * unit)  # where the under strand stops short of a crossing

    def fmt(p):
        return "%.1f %.1f" % (p.real, p.imag)

    def towards(p, q, length):
        return p + (q - p) / abs(q - p) * length

    def along(loop, broken=()):
        """The rounded path through a closed list of points; broken holds the places
        in the list where the strand passes under and so leaves a gap."""
        out = []
        for i, v in enumerate(loop):
            p, a, b = at[v], at[loop[i - 1]], at[loop[(i + 1) % len(loop)]]
            if i in broken:
                out.append("L %s M %s" % (fmt(towards(p, a, gap)), fmt(towards(p, b, gap))))
            elif v < n:  # straight through a crossing, or a region's corner there
                out.append("L " + fmt(p))
            else:  # a bend, rounded within 0.4 of a unit
                out.append("L " + fmt(towards(p, a, 0.4 * unit)))
                out.append("Q %s %s" % (fmt(p), fmt(towards(p, b, 0.4 * unit))))
        begin = " ".join(out[-1].split()[-2:])
        return "M %s %s" % (begin, " ".join(out))

    def disc(p, text):
        r = 0.35 * unit
        return ('<circle cx="%.1f" cy="%.1f" r="%.1f" fill="#fff" stroke="#312e81"/>'
                '<text x="%.1f" y="%.1f" font-size="%.1f" font-family="sans-serif"'
                ' text-anchor="middle" fill="#312e81">%s</text>' % (
                    p.real, p.imag, min(r, 12), p.real, p.imag + min(r, 12) * 0.45,
                    min(1.3 * r, 14), text))

    path, under, d = [], set(), 0
    for _ in range(2 * n):
        if theta[d] % 2 == 0:  # arriving on an under slot
            under.add(len(path) + len(chain_of(theta, chains, d)) - 1)
        path += chain_of(theta, chains, d)[:-1]
        d = E.opp(theta[d])
    under = {i % len(path) for i in under}
    body, numbers = [], []
    offered = [move[1] for move in G.lit(diagram)]
    offered = [set(o) if isinstance(o, tuple) else {o} for o in offered]
    spots = region_spots(diagram)
    for r, region in enumerate(E.faces(theta)):  # tint and number the lit regions
        if any(o & set(region) for o in offered):
            corners = [v for d in region for v in chain_of(theta, chains, d)[:-1]]
            body.append('<path d="%s Z" fill="#ffd9c7"/>' % along(corners))
            numbers.append(disc(screen(spots[r]), len(numbers) + 1))
    body.append('<path d="%s" fill="none" stroke="#312e81" stroke-width="3"'
                ' stroke-linejoin="round"/>' % along(path, under))
    if strands:
        for i, p in enumerate(strand_spots(diagram).values()):
            numbers.append(disc(screen(p), i + 1))
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d">'
            '<rect width="100%%" height="100%%" fill="#fff"/>%s</svg>' % (
                size, size, "".join(body + numbers)))


# ------------------------------------------------------------------ the checks

def faults(diagram):
    """What is wrong with a drawing (all should be 0), its size and the time taken."""
    theta, outer = diagram
    n = len(theta) // 4
    began = time.time()
    points, chains = layout(diagram)
    took = time.time() - began
    segments = [(a, b) for chain in chains.values() for a, b in zip(chain, chain[1:])]
    spans = [((min(points[a].real, points[b].real), max(points[a].real, points[b].real)),
              (min(points[a].imag, points[b].imag), max(points[a].imag, points[b].imag)))
             for a, b in segments]
    bad = sum(1 for (x, y) in spans if x[0] != x[1] and y[0] != y[1])  # not on a grid line
    bad += sum(1 for (x, y) in spans if x[0] == x[1] and y[0] == y[1])  # no length
    meet = 0  # two segments with no common end that touch or cross
    for i, ((x, y), (a, b)) in enumerate(zip(spans, segments)):
        for (u, v), (c, d) in zip(spans[i + 1:], segments[i + 1:]):
            if not {a, b} & {c, d}:
                meet += x[0] <= u[1] and u[0] <= x[1] and y[0] <= v[1] and v[0] <= y[1]
    turned_wrong = 0
    for region in E.faces(theta):  # inner regions anticlockwise, the outer one clockwise
        corners = [points[v] for d in region for v in chain_of(theta, chains, d)[:-1]]
        area = sum((p.conjugate() * q).imag for p, q in zip(corners, corners[1:] + corners[:1]))
        turned_wrong += (area < 0) != (outer in region)
    for c in range(n):  # slots 0..3 leave every crossing anticlockwise
        ways = [points[chain_of(theta, chains, 4 * c + s)[1]] - points[c] for s in range(4)]
        ways = [w / abs(w) for w in ways]
        turned_wrong += any(abs(ways[(s + 1) % 4] - ways[s] * 1j) > 1e-9 for s in range(4))
    # number places: each in its own region, half a unit clear; strand numbers apart
    spots = region_spots(diagram)
    placed_wrong = 0
    for r, region in enumerate(E.faces(theta)):
        if outer in region:
            continue
        corners = [points[v] for d in region for v in chain_of(theta, chains, d)[:-1]]
        p = spots[r]
        inside = sum((a.imag > p.imag) != (b.imag > p.imag)
                     and p.real < a.real + (b.real - a.real) * (p.imag - a.imag) / (b.imag - a.imag)
                     for a, b in zip(corners, corners[1:] + corners[:1])) % 2
        near = min(abs(complex(min(max(p.real, x[0]), x[1]), min(max(p.imag, y[0]), y[1])) - p)
                   for x, y in spans)
        placed_wrong += not inside or near < 0.5 - 1e-9
    strand = list(strand_spots(diagram).values())
    placed_wrong += sum(abs(p - q) < 0.7 for i, p in enumerate(strand) for q in strand[i + 1:])
    return n, bad, meet, turned_wrong, side_of(points), len(points) - n, took, placed_wrong


def heavy(start, count, seed, cap, share=0.7):
    """A player who mostly adds crossings: the hardest positions to draw."""
    rng, d, out = random.Random(seed), start, []
    while len(out) < count:
        options = list(E.moves(d, cap, True))
        adds = [m for m in options if m[0] in ("R1+", "R2+")]
        rest = [m for m in options if m not in adds]
        d = rng.choice(adds if adds and (rng.random() < share or not rest) else rest)[3]
        if not d[0]:
            d = start
        out.append(d)
    return out


def survivors(before, move):
    n = E.size(before)
    if move[0] not in ("R1-", "R2-"):
        return [(c, c) for c in range(n)]
    gone = {d // 4 for d in E.face_of(before[0], move[1])}
    return [(old, new) for new, old in enumerate(c for c in range(n) if c not in gone)]


def movement(start, path):
    """Along a line of play, the median move of the surviving crossings, as a share
    of the board."""
    turn, shown = 1, fitted(layout(start)[0], 1)
    before, medians = start, []
    for move in path:
        after = move[3]
        if not after[0]:
            break
        kept = survivors(before, move)
        turn, now = steady(shown, layout(after)[0], kept, turn)
        moved = sorted(abs(now[new] - shown[old]) for old, new in kept)
        medians.append(moved[len(moved) // 2])
        before, shown = after, now
    medians.sort()
    return medians[len(medians) // 2], medians[-1]


# the widest drawing a search for wide ones found: 24 moves, at most 14 crossings
SPIRAL = ("tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-t0.0-k1.4.2-k9.e.0-"
          "kh.m.0-kp.u.0-kx.12.0-k15.1a.0")


def main(folder):
    os.makedirs(folder, exist_ok=True)
    start = G.goeritz()
    path, _ = G.search(start, 12, True)
    way = [start] + [m[3] for m in path if m[3][0]]
    sets = [("the 18-move way", way),
            ("random walk, at most 14", G.walk_diagrams(start, 4000, seed=4)[::4]),
            ("mostly adding, at most 14", heavy(start, 4000, 11, 14)[::4]),
            ("mostly adding, 15 and 16", [d for d in heavy(start, 4000, 11, 16) if E.size(d) >= 15][::4])]
    with multiprocessing.Pool() as pool:
        for name, positions in sets:
            found = pool.map(faults, positions)
            sides = sorted(f[4] for f in found)
            print("%s: %d drawings of %d to %d crossings; segments off the grid or empty %d;"
                  " segments meeting without a shared end %d; wrong turning %d; grid side:"
                  " median %d, largest %d, so a unit on a 343 px board is at least %.1f px;"
                  " most bends %d; slowest %.0f ms (unoptimised Python); number places"
                  " outside their region or too close %d" % (
                      name, len(found), min(f[0] for f in found), max(f[0] for f in found),
                      sum(f[1] for f in found), sum(f[2] for f in found), sum(f[3] for f in found),
                      sides[len(sides) // 2], sides[-1], 319 / sides[-1],
                      max(f[5] for f in found), 1000 * max(f[6] for f in found),
                      sum(f[7] for f in found)))
    spiral = start
    for step in SPIRAL.split("-"):
        spiral = E.apply(spiral, step)
    found = faults(spiral)
    print("the widest drawing found (a replay of %d moves): %d crossings, grid side %d, a unit"
          " of %.1f px; faults %d" % (len(SPIRAL.split("-")), found[0], found[4],
                                      319 / found[4], sum(found[1:4]) + found[7]))
    print("along the 18-move way, the median crossing moves %.3f of the board per move"
          " (worst move: %.3f)" % movement(start, path))
    for i, position in enumerate(way):
        with open("%s/way%02d-%d.svg" % (folder, i, E.size(position)), "w") as f:
            f.write(svg(position))
    with open("%s/strands00-11.svg" % folder, "w") as f:
        f.write(svg(start, strands=True))
    nested = max(sets[2][1], key=lambda d: side_of(layout(d)[0]))
    with open("%s/largest-%d.svg" % (folder, E.size(nested)), "w") as f:
        f.write(svg(nested))


if __name__ == "__main__":
    main(sys.argv[1])
