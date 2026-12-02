/** House bot "Rusher": workers, then marines at once, attacks early (AC-21). Plain JavaScript, run through the same sandbox as any bot. */
export default `// Rusher: a few workers on the nearest ore, one barracks, then marines, and attack early.
var info = null;
var attackSize = 0;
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

function onTick(view, api) {
  if (!attackSize) attackSize = 4 + api.random(3);
  var base = null, barracks = [], workers = [], army = [];
  for (var i = 0; i < view.buildings.length; i++) { var b = view.buildings[i]; if (b.type === 'base') base = b; else barracks.push(b); }
  for (var j = 0; j < view.units.length; j++) { var u = view.units[j]; if (u.type === 'worker') workers.push(u); else army.push(u); }
  if (!base) return;
  var node = nearestNode(view, base);

  var builder = null;
  for (var w = 0; w < workers.length; w++) if (workers[w].order.type === 'build') builder = workers[w];
  if (barracks.length === 0 && !builder && view.ore >= 150 && workers.length) {
    var dx = sign(info.enemyStart.x - base.x), dy = sign(info.enemyStart.y - base.y);
    var spots = [[3 * dx, 3 * dy], [3 * dx, 2 * dy], [2 * dx, 3 * dy], [4 * dx, 2 * dy], [2 * dx, 4 * dy], [4 * dx, 4 * dy]];
    var s = spots[tries % spots.length];
    tries++;
    if (isFree(view, base.x + s[0], base.y + s[1])) { builder = workers[0]; api.build(builder.id, 'barracks', base.x + s[0], base.y + s[1]); }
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

  if (!base.training && workers.length < 5 && view.ore >= 50) api.train(base.id, 'worker');
  for (var r = 0; r < barracks.length; r++) {
    var bk = barracks[r];
    if (bk.done && !bk.training && view.ore >= 75) api.train(bk.id, 'marine');
  }

  if (army.length >= attackSize) attacking = true;
  for (var a = 0; a < army.length; a++) {
    var unit = army[a];
    if (attacking) { if (unit.order.type === 'idle') api.attackMove(unit.id, info.enemyStart.x, info.enemyStart.y); }
    else if (unit.order.type === 'idle' && dist(unit, base) > 4) api.attackMove(unit.id, base.x + 2 * sign(info.enemyStart.x - base.x), base.y + 2 * sign(info.enemyStart.y - base.y));
  }
}
`;
