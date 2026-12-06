/**
 * House bot "Scout and counter" (AC-22): it sends a worker to look at the enemy's base, then trains the combat unit
 * that counters what it saw (brutes against marines, marines against brutes, against both a mix in the ratio of
 * the marines to the brutes it saw). Plain JavaScript, run through the same sandbox as any bot. It came with the
 * hub's milestone 4.
 */
export default `// Scout and counter: one worker looks at the enemy's base early; the barracks then trains what beats what it saw.
// Brutes against marines, marines against brutes; having seen both, a brute for each marine seen and a marine for
// each brute; marines until it has seen any.
var info = null;
var scoutId = -1;
var scoutSent = -1;
var seenMarines = {}, seenBrutes = {};
var nMarines = 0, nBrutes = 0;
var made = 0;
var attacking = false;
var tries = 0;

function onStart(i) { info = i; }

function dist(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }

function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function nearestNode(view, p) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < view.nodes.length; i++) {
    var n = view.nodes[i];
    var d = dist(n, p);
    if (n.amount > 0 && d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function isFree(view, x, y) {
  if (!info || x < 1 || y < 1 || x >= info.map.width - 1 || y >= info.map.height - 1) return false;
  if (info.map.walls[y][x] === '#') return false;
  var lists = [view.nodes, view.units, view.buildings, view.enemies];
  for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].x === x && lists[l][i].y === y) return false;
  return true;
}

// The cell the scout heads for: five cells short of the enemy's base, on the way from its own, so it sees the base.
function lookout(base) {
  var e = info.enemyStart;
  var x = e.x - 5 * sign(e.x - base.x), y = e.y - 5 * sign(e.y - base.y);
  for (var r = 0; r < 4; r++) {
    for (var dx = -r; dx <= r; dx++) for (var dy = -r; dy <= r; dy++) {
      var cx = x + dx, cy = y + dy;
      if (cx >= 0 && cy >= 0 && cx < info.map.width && cy < info.map.height && info.map.walls[cy][cx] !== '#') return { x: cx, y: cy };
    }
  }
  return { x: e.x, y: e.y };
}

// What beats what was seen: brutes against marines, marines against brutes; with both, brutes and marines in the
// ratio of the marines and brutes it saw (a brute for each marine seen, a marine for each brute).
function counter(army) {
  if (nMarines && !nBrutes) return 'brute';
  if (nBrutes && !nMarines) return 'marine';
  if (nMarines && nBrutes) {
    var b = 0, m = 0;
    for (var i = 0; i < army.length; i++) { if (army[i].type === 'brute') b++; else m++; }
    return b * nBrutes <= m * nMarines ? 'brute' : 'marine';
  }
  return 'marine';
}

function onTick(view, api) {
  for (var s = 0; s < view.enemies.length; s++) {
    var en = view.enemies[s];
    if (en.type === 'marine' && !seenMarines[en.id]) { seenMarines[en.id] = 1; nMarines++; }
    if (en.type === 'brute' && !seenBrutes[en.id]) { seenBrutes[en.id] = 1; nBrutes++; }
  }
  var base = null, barracks = [], workers = [], army = [], scout = null;
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    if (u.id === scoutId) scout = u;
    else if (u.type === 'worker') workers.push(u);
    else army.push(u);
  }
  if (!base) return;

  // A scout at the start, and another if it died before anything was seen, at most every 500 ticks.
  if (!scout && workers.length > 1 && (scoutSent < 0 || (!nMarines && !nBrutes && view.tick - scoutSent >= 500))) {
    scout = workers.shift();
    scoutId = scout.id;
    scoutSent = view.tick;
  }
  if (scout) {
    var spot = lookout(base);
    if (scout.order.type !== 'move' || scout.order.x !== spot.x || scout.order.y !== spot.y) {
      if (scout.x !== spot.x || scout.y !== spot.y) api.move(scout.id, spot.x, spot.y);
    }
  }

  var node = nearestNode(view, base);
  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  if (barracks.length < 2 && !builder && view.ore >= 150 && workers.length >= 3) {
    var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);
    var spots = [[3 * dx, 2 * dy], [2 * dx, 3 * dy], [3 * dx, -dy], [-dx, 3 * dy], [4 * dx, 2 * dy], [2 * dx, 4 * dy]];
    var p = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + p[0], base.y + p[1])) { builder = workers[0]; api.build(builder.id, 'barracks', base.x + p[0], base.y + p[1]); }
  }
  for (var k = 0; k < barracks.length; k++) {
    var site = barracks[k];
    if (!site.done && !builder && workers.length) { builder = workers[0]; api.build(builder.id, 'barracks', site.x, site.y); }
  }
  for (var m = 0; m < workers.length; m++) {
    var wk = workers[m];
    if (wk === builder || !node) continue;
    if (wk.order.type !== 'mine') api.mine(wk.id, node.id);
  }

  if (!base.training && workers.length < 6 && view.ore >= 50) api.train(base.id, 'worker');
  // What this tick trains counts toward the mix as it is chosen, so two free barracks follow the ratio too.
  var mix = army.slice();
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    if (!bk.done || bk.training) continue;
    var kind = counter(mix);
    if (view.ore >= (kind === 'brute' ? 125 : 75)) { api.train(bk.id, kind); made++; mix.push({ type: kind }); }
  }

  if (army.length >= 6) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 4) api.attackMove(unit.id, base.x + 2 * sign(info.enemyStart.x - base.x), base.y + 2 * sign(info.enemyStart.y - base.y));
  }
}
`;
