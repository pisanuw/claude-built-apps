/** House bot "Turtler": economy first, defends, attacks late (AC-21). Plain JavaScript, run through the same sandbox as any bot. */
export default `// Turtler: ten workers, two barracks, brutes and marines that guard the base, then one big attack late.
var info = null;
var attackTick = 0;
var attacking = false;
var tries = 0;
var nextUnit = 0;

function onStart(i) { info = i; }

function dist(a, b) { return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)); }

function sign(v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

function nearestNode(view, p, skip) {
  var best = null, bestD = 1e9;
  for (var i = 0; i < view.nodes.length; i++) {
    var n = view.nodes[i];
    var d = dist(n, p) + (n.id === skip ? 3 : 0);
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

function onTick(view, api) {
  if (!attackTick) attackTick = 1500 + api.random(200);
  var base = null, barracks = [], workers = [], army = [];
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) { var u = view.units[j]; if (u.type === 'worker') workers.push(u); else army.push(u); }
  if (!base) return;
  var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);

  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  var allDone = true;
  for (var k = 0; k < barracks.length; k++) {
    var site = barracks[k];
    if (!site.done) { allDone = false; if (!builder && workers.length) { builder = workers[0]; api.build(builder.id, 'barracks', site.x, site.y); } }
  }
  var wantBarracks = workers.length >= 8 ? 2 : 0;
  if (barracks.length < wantBarracks && allDone && !builder && view.ore >= 150 && workers.length) {
    var spots = [[2 * dx, -2 * dy], [-2 * dx, 2 * dy], [3 * dx, -dy], [-dx, 3 * dy], [3 * dx, 0], [0, 3 * dy]];
    var s = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + s[0], base.y + s[1])) { builder = workers[workers.length - 1]; api.build(builder.id, 'barracks', base.x + s[0], base.y + s[1]); }
  }

  var first = nearestNode(view, base, -1);
  for (var m = 0; m < workers.length; m++) {
    var wk = workers[m];
    if (wk === builder) continue;
    if (wk.order.type !== 'mine') {
      var n = m % 2 === 0 || !first ? first : nearestNode(view, base, first.id);
      if (n) api.mine(wk.id, n.id);
    }
  }
  if (!base.training && workers.length < 10 && view.ore >= 50) api.train(base.id, 'worker');
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    var kind = nextUnit % 2 === 0 ? 'brute' : 'marine';
    var cost = kind === 'brute' ? 125 : 75;
    if (bk.done && !bk.training && view.ore >= cost && workers.length >= 8) { api.train(bk.id, kind); nextUnit++; }
  }

  var threat = null;
  for (var e = 0; e < view.enemies.length; e++) if (dist(view.enemies[e], base) <= 10) { threat = view.enemies[e]; break; }
  if (army.length >= 12 || view.tick >= attackTick) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (threat) { if (unit.order.type !== 'attackMove' || unit.order.x !== threat.x || unit.order.y !== threat.y) api.attackMove(unit.id, threat.x, threat.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 3) api.attackMove(unit.id, base.x + 2 * dx, base.y + 2 * dy);
  }
}
`;
