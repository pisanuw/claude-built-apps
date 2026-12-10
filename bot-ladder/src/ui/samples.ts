/**
 * The sample bots (AC-102, the owner's directive of 2026-12-09): five complete bots a visitor can open in the editor
 * from the home page's "Samples" list, and that /docs lists by plan name. Each plays a different plan, is written only
 * against the API that /docs and the starter document, and has a comment on or directly above every `api.` call, as
 * the starter does (AC-9). They are page code, not house bots: nothing here is in src/core/ (D-215).
 */
import { el } from './dom.ts';

export interface SampleBot {
  /** A short id for the page's controls and tests. */
  key: string;
  /** The plan's short name, shown in the Samples list and on /docs. */
  name: string;
  /** One line on how it plays, shown beside the name. */
  blurb: string;
  source: string;
}

const GUARD_POST = `// Guard post: a defensive plan that never leaves home.
// Eight workers mine the two nearest ore nodes and an early barracks trains marines. The marines wait at a post between
// the base and the enemy, fight only what comes within 8 cells of the base, and win on value at the tick cap.

var info = null;
var tries = 0; // how many barracks spots have been tried, so a blocked spot is not tried for ever

function onStart(startInfo) {
  info = startInfo;
}

// Chebyshev distance: the larger of the x and y differences, as the rules measure range and vision.
function dist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function sign(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

// A cell is free for a building when it is inside the map, not a wall, and nothing we can see stands on it.
function isFree(view, x, y) {
  if (x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].x === x && lists[l][i].y === y) return false;
    }
  }
  return true;
}

function onTick(view, api) {
  // Sort what we own into lists once a tick.
  var base = null, barracks = null, workers = [], marines = [], builder = null;
  view.buildings.forEach(function (b) {
    if (b.type === 'base') base = b;
    else barracks = b;
  });
  view.units.forEach(function (u) {
    if (u.type === 'worker') workers.push(u);
    else marines.push(u);
    if (u.order.type === 'build') builder = u;
  });
  if (!base) return;
  var toEnemy = { x: sign(info.enemyStart.x - base.x), y: sign(info.enemyStart.y - base.y) };

  // The two nearest nodes that still hold ore: half the workers on each, so they do not queue at one node.
  var nodes = view.nodes.filter(function (n) { return n.amount > 0; });
  nodes.sort(function (a, b) { return dist(a, base) - dist(b, base); });
  nodes = nodes.slice(0, 2);

  // One barracks as soon as there is ore for it, and a worker to build it. Spots are tried on the enemy's side of the
  // base, one a tick.
  if (!barracks && !builder && workers.length > 0 && view.ore >= 150) {
    var spots = [[3, 3], [3, 2], [2, 3], [4, 2], [2, 4]];
    var s = spots[tries % spots.length];
    tries++;
    var x = base.x + s[0] * toEnemy.x, y = base.y + s[1] * toEnemy.y;
    if (isFree(view, x, y)) {
      builder = workers[workers.length - 1];
      // api.build(workerId, 'barracks', x, y): the worker walks next to the cell, pays 150 ore and builds there.
      api.build(builder.id, 'barracks', x, y);
    }
  }
  // A site left unfinished (its builder was killed) gets another worker.
  if (barracks && !barracks.done && !builder && workers.length > 0) {
    builder = workers[0];
    // api.build on a site of ours resumes it.
    api.build(builder.id, 'barracks', barracks.x, barracks.y);
  }

  workers.forEach(function (w, i) {
    if (w === builder || w.order.type !== 'idle' || nodes.length === 0) return;
    // api.mine(workerId, nodeId): mine, carry the ore home, and go back, until the node is empty.
    api.mine(w.id, nodes[i % nodes.length].id);
  });

  // Workers first, up to eight; then marines for as long as there is room under the units cap.
  var room = view.supply.used < view.supply.max;
  if (room && !base.training && workers.length < 8 && view.ore >= 50) {
    // api.train(buildingId, 'worker'): a base trains workers.
    api.train(base.id, 'worker');
  }
  if (room && barracks && barracks.done && !barracks.training && view.ore >= 75) {
    // api.train(buildingId, 'marine'): a finished barracks trains marines and brutes.
    api.train(barracks.id, 'marine');
  }

  // The nearest enemy within 8 cells of the base, if any: the only thing the marines fight.
  var threat = null;
  view.enemies.forEach(function (e) {
    if (dist(e, base) <= 8 && (!threat || dist(e, base) < dist(threat, base))) threat = e;
  });
  var post = { x: base.x + 3 * toEnemy.x, y: base.y + 3 * toEnemy.y };
  marines.forEach(function (m) {
    if (threat) {
      if (m.order.type === 'attack' && m.order.target === threat.id) return;
      // api.attack(unitId, enemyId): chase this enemy and hit it until it dies or goes out of sight.
      api.attack(m.id, threat.id);
    } else if (dist(m, post) > 2 && (m.order.type === 'idle' || dist(m, base) > 10)) {
      // api.attackMove(unitId, x, y): back to the post, fighting anything met on the way.
      api.attackMove(m.id, post.x, post.y);
    }
  });
}
`;

const BRUTE_PUSH = `// Brute push: slow, tough brutes that attack three at a time.
// Five workers mine and one barracks trains only brutes. Each time three brutes stand ready at the rally point, they
// walk together to the enemy's base, fighting on the way, while the next three gather.

var info = null;
var tries = 0;
var sent = {}; // the ids of brutes already sent to attack (plain objects keep what you put in them across ticks)

function onStart(startInfo) {
  info = startInfo;
}

function dist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function sign(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function isFree(view, x, y) {
  if (x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].x === x && lists[l][i].y === y) return false;
    }
  }
  return true;
}

// The node with ore nearest to a cell, or null.
function nearestNode(view, p) {
  var best = null;
  view.nodes.forEach(function (n) {
    if (n.amount > 0 && (!best || dist(n, p) < dist(best, p))) best = n;
  });
  return best;
}

function onTick(view, api) {
  var base = null, barracks = null, workers = [], brutes = [], builder = null;
  view.buildings.forEach(function (b) {
    if (b.type === 'base') base = b;
    else barracks = b;
  });
  view.units.forEach(function (u) {
    if (u.type === 'worker') workers.push(u);
    else brutes.push(u);
    if (u.order.type === 'build') builder = u;
  });
  if (!base) return;
  var toEnemy = { x: sign(info.enemyStart.x - base.x), y: sign(info.enemyStart.y - base.y) };
  var rally = { x: base.x + 4 * toEnemy.x, y: base.y + 4 * toEnemy.y };

  if (!barracks && !builder && workers.length >= 4 && view.ore >= 150) {
    var spots = [[2, 3], [3, 2], [3, 3], [2, 4], [4, 2]];
    var s = spots[tries % spots.length];
    tries++;
    var x = base.x + s[0] * toEnemy.x, y = base.y + s[1] * toEnemy.y;
    if (isFree(view, x, y)) {
      builder = workers[0];
      // api.build(workerId, 'barracks', x, y): place a barracks and build it.
      api.build(builder.id, 'barracks', x, y);
    }
  }
  if (barracks && !barracks.done && !builder && workers.length > 0) {
    builder = workers[0];
    // api.build on our own unfinished site carries on with it.
    api.build(builder.id, 'barracks', barracks.x, barracks.y);
  }

  var node = nearestNode(view, base);
  workers.forEach(function (w) {
    if (w === builder || w.order.type !== 'idle' || !node) return;
    // api.mine(workerId, nodeId): mine the nearest node until it is empty.
    api.mine(w.id, node.id);
  });

  var room = view.supply.used < view.supply.max;
  if (room && !base.training && workers.length < 5 && view.ore >= 50) {
    // api.train(baseId, 'worker'): one more worker.
    api.train(base.id, 'worker');
  }
  if (room && barracks && barracks.done && !barracks.training && view.ore >= 125) {
    // api.train(barracksId, 'brute'): 120 hit points, hits hard, but only next to its target and slowly.
    api.train(barracks.id, 'brute');
  }

  // Brutes not yet sent wait at the rally point; three that are there go together.
  var ready = [];
  brutes.forEach(function (b) {
    if (sent[b.id]) {
      // A sent brute that stopped (its fight is over) carries on to the enemy's base.
      if (b.order.type === 'idle' && dist(b, info.enemyStart) > 1) {
        // api.attackMove(unitId, x, y): walk to the enemy's start, fighting whatever comes in range.
        api.attackMove(b.id, info.enemyStart.x, info.enemyStart.y);
      }
    } else if (dist(b, rally) <= 2) {
      ready.push(b);
    } else if (b.order.type === 'idle') {
      // api.move(unitId, x, y): walk to the rally point, ignoring enemies on the way.
      api.move(b.id, rally.x, rally.y);
    }
  });
  if (ready.length >= 3) {
    ready.forEach(function (b) {
      sent[b.id] = true;
      // api.attackMove: the group of three sets off.
      api.attackMove(b.id, info.enemyStart.x, info.enemyStart.y);
    });
    // The brutes not sent yet, counted after this group: the ones sent earlier are out fighting, not at home.
    var home = 0;
    brutes.forEach(function (b) {
      if (!sent[b.id]) home++;
    });
    // api.log(...values): a line in the bot console, at the tick it was written.
    api.log('Three brutes set off; brutes still at home:', home);
  }
}
`;

const SCOUT_AND_RAID = `// Scout and raid: find the enemy's barracks, then hit it before the base.
// From tick 300, when the enemy has had time to place a barracks, one worker walks to a lookout 4 cells from the enemy's
// start, inside a worker's sight of 5 cells; it goes again 500 ticks later only while no barracks is known and the raid
// has not begun (the raid, at five marines, usually begins first). The bot remembers every enemy building it has seen,
// since view.enemies holds only what is in sight now, and marines in groups of five attack the remembered barracks first.

var info = null;
var tries = 0;
var scoutId = -1;     // the worker out scouting now, or -1
var nextTrip = 300;   // the tick from which the next scouting trip may start
var known = {};       // enemy buildings seen so far, by id: { id, type, x, y }
var attacking = false;

function onStart(startInfo) {
  info = startInfo;
}

function dist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function sign(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function isWall(x, y) {
  return x < 0 || y < 0 || x >= info.map.width || y >= info.map.height || info.map.walls[y][x] === '#';
}

function isFree(view, x, y) {
  if (x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1 || isWall(x, y)) return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].x === x && lists[l][i].y === y) return false;
    }
  }
  return true;
}

function nearestNode(view, p) {
  var best = null;
  view.nodes.forEach(function (n) {
    if (n.amount > 0 && (!best || dist(n, p) < dist(best, p))) best = n;
  });
  return best;
}

// Where the scout looks from: 4 cells short of the enemy's start on the way from ours, or the nearest open cell to that
// which is still at most 4 cells from the start. A worker sees 5 cells, and the scout turns home once it is within 1 cell
// of the lookout, so at most 5 cells from the start: it sees the enemy's base and the cells on our side of it. A barracks
// beside or behind the base, on the far side from us, can be out of its sight.
function lookout(base) {
  var e = info.enemyStart;
  var cx = e.x - 4 * sign(e.x - base.x), cy = e.y - 4 * sign(e.y - base.y);
  for (var r = 0; r < 4; r++) {
    for (var dx = -r; dx <= r; dx++) {
      for (var dy = -r; dy <= r; dy++) {
        var p = { x: cx + dx, y: cy + dy };
        if (!isWall(p.x, p.y) && dist(p, e) <= 4 && dist(p, e) > 0) return p;
      }
    }
  }
  return { x: e.x, y: e.y };
}

// The enemy barracks remembered, as a count.
function knownBarracks() {
  var n = 0;
  for (var id in known) if (known[id].type === 'barracks') n++;
  return n;
}

// What to attack: the remembered barracks nearest to our base, else the remembered base, else the enemy's start.
function target(base) {
  var best = null;
  for (var id in known) {
    var k = known[id];
    if (k.type === 'barracks' && (!best || dist(k, base) < dist(best, base))) best = k;
  }
  if (best) return best;
  for (var id2 in known) if (known[id2].type === 'base') return known[id2];
  return info.enemyStart;
}

function onTick(view, api) {
  var base = null, barracks = null, workers = [], marines = [], scout = null, builder = null;
  view.buildings.forEach(function (b) {
    if (b.type === 'base') base = b;
    else barracks = b;
  });
  view.units.forEach(function (u) {
    if (u.id === scoutId) scout = u;
    else if (u.type === 'worker') workers.push(u);
    else marines.push(u);
    if (u.order.type === 'build') builder = u;
  });
  if (!base) return;

  // Remember enemy buildings in sight; forget one when a unit of ours stands near its cell and it is gone.
  var inSight = {};
  view.enemies.forEach(function (e) {
    inSight[e.id] = true;
    if (e.type === 'barracks' || e.type === 'base') known[e.id] = { id: e.id, type: e.type, x: e.x, y: e.y };
  });
  for (var id in known) {
    if (inSight[id]) continue;
    for (var i = 0; i < view.units.length; i++) {
      if (dist(view.units[i], known[id]) <= 3) { delete known[id]; break; }
    }
  }

  // A scout that was killed on the way: the next trip waits its 500 ticks.
  if (scoutId >= 0 && !scout) {
    scoutId = -1;
    nextTrip = view.tick + 500;
  }
  // A trip starts when it is time (tick 300, then 500 ticks after the last trip), no barracks is known yet and the raid
  // has not begun, so once five marines have set off there is no other trip. The scout is a mining worker, the last in
  // the list (the first one builds), and it goes back to mining when it comes home.
  if (scoutId < 0 && view.tick >= nextTrip && knownBarracks() === 0 && !attacking && workers.length > 2) {
    var pick = workers.length - 1;
    if (workers[pick] === builder) pick--;
    scout = workers.splice(pick, 1)[0];
    scoutId = scout.id;
  }
  if (scout) {
    var spot = lookout(base);
    if (dist(scout, spot) <= 1) {
      // At the lookout: what it sees now is already in known (above). It joins the miners below, and may go again 500
      // ticks later, if no barracks was found and the raid has not begun.
      scoutId = -1;
      nextTrip = view.tick + 500;
      workers.push(scout);
      // api.log: say what the scout found.
      api.log('Scout at the lookout on tick', view.tick, 'knows', Object.keys(known).length, 'enemy buildings,', knownBarracks(), 'of them barracks');
    } else if (scout.order.type !== 'move' || scout.order.x !== spot.x || scout.order.y !== spot.y) {
      // api.move(unitId, x, y): walk to the lookout, ignoring enemies on the way.
      api.move(scout.id, spot.x, spot.y);
    }
  }

  var toEnemy = { x: sign(info.enemyStart.x - base.x), y: sign(info.enemyStart.y - base.y) };
  if (!barracks && !builder && workers.length >= 4 && view.ore >= 150) {
    var spots = [[3, 2], [2, 3], [3, 3], [4, 2], [2, 4]];
    var s = spots[tries % spots.length];
    tries++;
    var x = base.x + s[0] * toEnemy.x, y = base.y + s[1] * toEnemy.y;
    if (isFree(view, x, y)) {
      builder = workers[0];
      // api.build(workerId, 'barracks', x, y): place and build our barracks.
      api.build(builder.id, 'barracks', x, y);
    }
  }
  if (barracks && !barracks.done && !builder && workers.length > 0) {
    builder = workers[0];
    // api.build on our own unfinished site resumes it.
    api.build(builder.id, 'barracks', barracks.x, barracks.y);
  }

  // Every worker that is not mining or building mines: an idle one, and the scout back from its trip.
  var node = nearestNode(view, base);
  workers.forEach(function (w) {
    if (w === builder || w.order.type === 'mine' || w.order.type === 'build' || !node) return;
    // api.mine(workerId, nodeId): mine the nearest node.
    api.mine(w.id, node.id);
  });

  var room = view.supply.used < view.supply.max;
  if (room && !base.training && workers.length < 6 && view.ore >= 50) {
    // api.train(baseId, 'worker'): another worker.
    api.train(base.id, 'worker');
  }
  if (room && barracks && barracks.done && !barracks.training && view.ore >= 75) {
    // api.train(barracksId, 'marine'): marines shoot from 4 cells away.
    api.train(barracks.id, 'marine');
  }

  // Five marines start the raid; after that every marine joins it. Each heads for the current target.
  if (marines.length >= 5) attacking = true;
  var goal = target(base);
  marines.forEach(function (m) {
    if (attacking) {
      if (m.order.type === 'attackMove' && m.order.x === goal.x && m.order.y === goal.y) return;
      if (m.order.type !== 'idle' && m.order.type !== 'attackMove') return;
      // api.attackMove(unitId, x, y): go for the target, fighting what comes in range on the way.
      api.attackMove(m.id, goal.x, goal.y);
    } else if (m.order.type === 'idle' && dist(m, base) > 3) {
      // api.attackMove: wait by the base until there are five.
      api.attackMove(m.id, base.x + 2 * toEnemy.x, base.y + 2 * toEnemy.y);
    }
  });
}
`;

const ECONOMY_BOOM = `// Economy boom: as many workers as the ore allows, then one big wave.
// Up to 14 workers spread over the three nearest ore nodes it knows of. When the ore it knows of runs low, one worker
// walks out across the map to find more nodes, since view.nodes keeps every node once seen. At 10 workers two barracks
// train brutes and marines in turn, which guard the base until a tick chosen with api.random, when they all attack together.

var info = null;
var tries = 0;
var waveTick = 0;      // chosen on the first tick
var waveSent = false;
var nextKind = 0;      // 0: a brute next, 1: a marine next
var waypoints = null;  // cells for the explorer to visit, nearest to our base first (made on the first tick)
var explorerId = -1;   // the worker out looking for ore, or -1
var nextExplorer = 0;  // the tick from which a new explorer may be sent (300 ticks after one is killed)
var sentTo = null;     // the waypoint the explorer was last sent to

function onStart(startInfo) {
  info = startInfo;
}

function dist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function sign(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function isFree(view, x, y) {
  if (x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].x === x && lists[l][i].y === y) return false;
    }
  }
  return true;
}

// The first open cell at most 3 cells from (x, y), or null.
function openCellNear(x, y) {
  for (var r = 0; r <= 3; r++) {
    for (var dx = -r; dx <= r; dx++) {
      for (var dy = -r; dy <= r; dy++) {
        var cx = x + dx, cy = y + dy;
        if (cx >= 0 && cy >= 0 && cx < info.map.width && cy < info.map.height && info.map.walls[cy][cx] !== '#') return { x: cx, y: cy };
      }
    }
  }
  return null;
}

// The centres of a 4 by 4 grid over the map, as open cells, leaving out those our base already sees (8 cells) and those
// near the enemy's start; nearest to our base first.
function makeWaypoints(base) {
  var list = [];
  for (var gy = 0; gy < 4; gy++) {
    for (var gx = 0; gx < 4; gx++) {
      var p = openCellNear(Math.floor(((gx + 0.5) * info.map.width) / 4), Math.floor(((gy + 0.5) * info.map.height) / 4));
      if (p && dist(p, base) > 8 && dist(p, info.enemyStart) > 8) list.push(p);
    }
  }
  list.sort(function (a, b) { return dist(a, base) - dist(b, base); });
  return list;
}

function onTick(view, api) {
  if (!waveTick) {
    // api.random(n): a whole number from 0 to n - 1, the same in every replay of this match.
    waveTick = 1600 + api.random(400);
  }
  var base = null, barracks = [], workers = [], army = [], builder = null;
  view.buildings.forEach(function (b) {
    if (b.type === 'base') base = b;
    else barracks.push(b);
  });
  view.units.forEach(function (u) {
    if (u.type === 'worker') workers.push(u);
    else army.push(u);
    if (u.order.type === 'build') builder = u;
  });
  if (!base) return;
  var toEnemy = { x: sign(info.enemyStart.x - base.x), y: sign(info.enemyStart.y - base.y) };
  if (!waypoints) waypoints = makeWaypoints(base);

  // Looking for ore: while the nodes it knows of hold less than 600 ore (as last seen), one worker walks the waypoints;
  // each node it passes within 5 cells of joins view.nodes. With enough ore known, it goes back to mining.
  var knownOre = 0;
  view.nodes.forEach(function (n) { knownOre += n.amount; });
  var explorer = null;
  workers.forEach(function (w) {
    if (w.id === explorerId) explorer = w;
  });
  // An explorer that was killed: the next one waits 300 ticks, so it does not walk at once into the same enemy.
  if (explorerId >= 0 && !explorer) {
    explorerId = -1;
    nextExplorer = view.tick + 300;
  }
  if (knownOre >= 600 || waypoints.length === 0) explorerId = -1;
  else if (!explorer && view.tick >= nextExplorer && workers.length > 2) {
    explorer = workers[workers.length - 1] === builder ? workers[workers.length - 2] : workers[workers.length - 1];
    explorerId = explorer.id;
    sentTo = null;
  }
  if (explorerId >= 0 && explorer) {
    // A waypoint reached, or one the explorer stopped short of (idle after the move to it: its only order, since it
    // never builds), is done; the next one is the target.
    if (sentTo === waypoints[0] && (dist(explorer, waypoints[0]) <= 2 || explorer.order.type === 'idle')) waypoints.shift();
    if (waypoints.length > 0 && sentTo !== waypoints[0]) {
      sentTo = waypoints[0];
      // api.move(unitId, x, y): the explorer walks to the next waypoint, seeing 5 cells around it on the way.
      api.move(explorer.id, sentTo.x, sentTo.y);
    }
  }

  // The three nearest nodes with ore, and how many workers mine each now (a unit's order names its node).
  var nodes = view.nodes.filter(function (n) { return n.amount > 0; });
  nodes.sort(function (a, b) { return dist(a, base) - dist(b, base); });
  nodes = nodes.slice(0, 3);
  var miners = {};
  workers.forEach(function (w) {
    if (w.order.type === 'mine') miners[w.order.node] = (miners[w.order.node] || 0) + 1;
  });

  // Two barracks once there are 10 workers, one at a time, built by a worker that is not the explorer, so its walk
  // goes on.
  var sites = barracks.filter(function (b) { return !b.done; });
  var stayers = workers.filter(function (w) { return w.id !== explorerId; });
  if (barracks.length < 2 && sites.length === 0 && !builder && workers.length >= 10 && stayers.length > 0 && view.ore >= 150) {
    var spots = [[3, 1], [1, 3], [3, 3], [4, 1], [1, 4], [4, 4]];
    var s = spots[tries % spots.length];
    tries++;
    var x = base.x + s[0] * toEnemy.x, y = base.y + s[1] * toEnemy.y;
    if (isFree(view, x, y)) {
      builder = stayers[stayers.length - 1];
      // api.build(workerId, 'barracks', x, y): place a barracks and build it.
      api.build(builder.id, 'barracks', x, y);
    }
  }
  if (sites.length > 0 && !builder && stayers.length > 0) {
    builder = stayers[0];
    // api.build on our own unfinished site resumes it.
    api.build(builder.id, 'barracks', sites[0].x, sites[0].y);
  }

  // Each worker that is not mining or building (an idle one, or the explorer back from its walk) goes to the node with
  // the fewest miners, the nearer node on a tie.
  workers.forEach(function (w) {
    if (w === builder || w.id === explorerId || w.order.type === 'mine' || w.order.type === 'build' || nodes.length === 0) return;
    var pick = nodes[0];
    nodes.forEach(function (n) {
      if ((miners[n.id] || 0) < (miners[pick.id] || 0)) pick = n;
    });
    miners[pick.id] = (miners[pick.id] || 0) + 1;
    // api.mine(workerId, nodeId): mine that node, carry the ore home, go back.
    api.mine(w.id, pick.id);
  });

  // view.ore is the ore at the tick's start: what this tick's orders spend is counted here, so two barracks do not
  // both spend the same ore (an order the ore cannot pay for is dropped, and the bot console says so).
  var ore = view.ore;
  var room = view.supply.used < view.supply.max;
  if (room && !base.training && workers.length < 14 && ore >= 50) {
    // api.train(baseId, 'worker'): the boom itself.
    api.train(base.id, 'worker');
    ore -= 50;
  }
  barracks.forEach(function (b) {
    var kind = nextKind === 0 ? 'brute' : 'marine';
    var cost = kind === 'brute' ? 125 : 75;
    if (!room || !b.done || b.training || ore < cost) return;
    // api.train(barracksId, 'brute' | 'marine'): brutes and marines in turn.
    api.train(b.id, kind);
    ore -= cost;
    nextKind = 1 - nextKind;
  });

  // Before the wave: meet any enemy within 7 cells of the base. At waveTick: everything attacks, and keeps attacking.
  if (!waveSent && view.tick >= waveTick && army.length > 0) {
    waveSent = true;
    // api.log(...values): one line in the bot console when the wave goes.
    api.log('Wave of', army.length, 'units on tick', view.tick);
  }
  var threat = null;
  view.enemies.forEach(function (e) {
    if (dist(e, base) <= 7 && (!threat || dist(e, base) < dist(threat, base))) threat = e;
  });
  army.forEach(function (u) {
    if (waveSent) {
      if (u.order.type !== 'idle') return;
      // api.attackMove(unitId, x, y): the wave walks to the enemy's start, fighting on the way.
      api.attackMove(u.id, info.enemyStart.x, info.enemyStart.y);
    } else if (threat) {
      if (u.order.type === 'attackMove' && u.order.x === threat.x && u.order.y === threat.y) return;
      // api.attackMove: to where the threat is now.
      api.attackMove(u.id, threat.x, threat.y);
    } else if (u.order.type === 'idle' && dist(u, base) > 3) {
      // api.move(unitId, x, y): back beside the base to wait.
      api.move(u.id, base.x + 2 * toEnemy.x, base.y + 2 * toEnemy.y);
    }
  });
}
`;

const FOCUS_FIRE = `// Focus fire: every marine shoots the same enemy, the weakest in sight.
// Six workers and one barracks make marines. Once six marines are together they advance on the enemy's base, and on
// every tick each marine attacks the enemy near the group with the fewest hit points, so enemies fall one at a time.

var info = null;
var tries = 0;
var advancing = false;

function onStart(startInfo) {
  info = startInfo;
}

function dist(a, b) {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function sign(v) {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function isFree(view, x, y) {
  if (x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) {
    for (var i = 0; i < lists[l].length; i++) {
      if (lists[l][i].x === x && lists[l][i].y === y) return false;
    }
  }
  return true;
}

function nearestNode(view, p) {
  var best = null;
  view.nodes.forEach(function (n) {
    if (n.amount > 0 && (!best || dist(n, p) < dist(best, p))) best = n;
  });
  return best;
}

// The enemy within 7 cells of a point with the fewest hit points; on a tie the lower id, as the rules break ties.
function weakestNear(view, p) {
  var best = null;
  view.enemies.forEach(function (e) {
    if (dist(e, p) > 7) return;
    if (!best || e.hp < best.hp || (e.hp === best.hp && e.id < best.id)) best = e;
  });
  return best;
}

function onTick(view, api) {
  var base = null, barracks = null, workers = [], marines = [], builder = null;
  view.buildings.forEach(function (b) {
    if (b.type === 'base') base = b;
    else barracks = b;
  });
  view.units.forEach(function (u) {
    if (u.type === 'worker') workers.push(u);
    else marines.push(u);
    if (u.order.type === 'build') builder = u;
  });
  if (!base) return;
  var toEnemy = { x: sign(info.enemyStart.x - base.x), y: sign(info.enemyStart.y - base.y) };

  if (!barracks && !builder && workers.length >= 5 && view.ore >= 150) {
    var spots = [[2, 2], [3, 2], [2, 3], [3, 3], [4, 2]];
    var s = spots[tries % spots.length];
    tries++;
    var x = base.x + s[0] * toEnemy.x, y = base.y + s[1] * toEnemy.y;
    if (isFree(view, x, y)) {
      builder = workers[0];
      // api.build(workerId, 'barracks', x, y): place a barracks and build it.
      api.build(builder.id, 'barracks', x, y);
    }
  }
  if (barracks && !barracks.done && !builder && workers.length > 0) {
    builder = workers[0];
    // api.build on our own unfinished site resumes it.
    api.build(builder.id, 'barracks', barracks.x, barracks.y);
  }

  var node = nearestNode(view, base);
  workers.forEach(function (w) {
    if (w === builder || w.order.type !== 'idle' || !node) return;
    // api.mine(workerId, nodeId): mine the nearest node.
    api.mine(w.id, node.id);
  });

  var room = view.supply.used < view.supply.max;
  if (room && !base.training && workers.length < 6 && view.ore >= 50) {
    // api.train(baseId, 'worker'): another worker.
    api.train(base.id, 'worker');
  }
  if (room && barracks && barracks.done && !barracks.training && view.ore >= 75) {
    // api.train(barracksId, 'marine'): marines, whose range of 4 lets several shoot one target at once.
    api.train(barracks.id, 'marine');
  }
  if (marines.length === 0) return;

  // The group's centre: the average cell of the marines.
  var cx = 0, cy = 0;
  marines.forEach(function (m) { cx += m.x; cy += m.y; });
  var centre = { x: Math.round(cx / marines.length), y: Math.round(cy / marines.length) };
  // Near home the base is the point to guard; out in the field it is the group itself.
  var focus = weakestNear(view, advancing ? centre : base) || weakestNear(view, centre);

  if (!advancing && marines.length >= 6) advancing = true;
  marines.forEach(function (m) {
    if (focus) {
      // Already on it: a command that changes nothing would only be dropped.
      if (m.order.type === 'attack' && m.order.target === focus.id) return;
      // api.attack(unitId, enemyId): every marine on the one weakest enemy.
      api.attack(m.id, focus.id);
    } else if (advancing) {
      if (m.order.type !== 'idle') return;
      // api.attackMove(unitId, x, y): advance on the enemy's start, fighting on the way.
      api.attackMove(m.id, info.enemyStart.x, info.enemyStart.y);
    } else if (m.order.type === 'idle' && dist(m, base) > 3) {
      // api.move(unitId, x, y): gather beside the base until there are six.
      api.move(m.id, base.x + 2 * toEnemy.x, base.y + 2 * toEnemy.y);
    }
  });
}
`;

/** The samples, in the order the list shows them: simplest plan first. */
export const SAMPLE_BOTS: readonly SampleBot[] = [
  { key: 'guard-post', name: 'Guard post', blurb: 'mines, trains marines and only defends its base; wins on value at the tick cap', source: GUARD_POST },
  { key: 'brute-push', name: 'Brute push', blurb: 'trains only brutes and sends them three at a time', source: BRUTE_PUSH },
  { key: 'scout-and-raid', name: 'Scout and raid', blurb: "sends a worker to look, remembers the enemy's buildings and raids the barracks first", source: SCOUT_AND_RAID },
  { key: 'economy-boom', name: 'Economy boom', blurb: 'fourteen workers, one sent to find more ore when it runs low, two barracks, then one big wave at a random tick', source: ECONOMY_BOOM },
  { key: 'focus-fire', name: 'Focus fire', blurb: 'six marines that all shoot the weakest enemy in sight', source: FOCUS_FIRE },
];

/** The words asked before a sample replaces text that is not saved, as for a saved version (R2.1-5, D-217). */
export const sampleConfirm = (name: string) => `Open the sample "${name}" in the editor? Your text there is replaced; saved versions stay.`;

/** The polite line under the list once a sample is in the editor (R7.F2-4). */
export const sampleOpened = (name: string) => `Opened the sample "${name}" in the editor.`;

/**
 * The home page's "Samples" list (AC-102 (d)): a disclosure whose summary is reachable by keyboard, and a button for
 * each sample named by its plan, with its blurb beside it as the button's description. `open` decides whether to ask,
 * and answers whether the sample went in; when it did, a polite status line says so (R7.F2-4).
 */
export function samplesList(open: (sample: SampleBot) => boolean): HTMLDetailsElement {
  const status = el('p', { id: 'samples-status', class: 'samples-note', role: 'status' });
  const items = SAMPLE_BOTS.map((s) => {
    const blurbId = `sample-blurb-${s.key}`;
    const button = el('button', { type: 'button', class: 'sample-open', 'data-sample': s.key, 'aria-describedby': blurbId }, s.name);
    button.addEventListener('click', () => {
      // Emptied first, so the same words after a second sample are announced again.
      status.textContent = '';
      if (!open(s)) return;
      // A height kept from an emptied line (R7.F4-2) gives way to this one's own.
      status.style.minHeight = '';
      status.textContent = sampleOpened(s.name);
    });
    return el('li', {}, button, ' ', el('span', { id: blurbId, class: 'sample-blurb' }, s.blurb));
  });
  return el(
    'details',
    { id: 'samples', class: 'samples' },
    el('summary', {}, `Samples: ${SAMPLE_BOTS.length} example bots to read and run`),
    el('p', { class: 'samples-note' }, 'Each opens in the editor in place of your text; if that text is not saved, the page asks first. The Docs page lists them too.'),
    el('ul', { class: 'sample-list' }, ...items),
    status,
  );
}
