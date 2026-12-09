/**
 * The starter bot on the home page (AC-9): `onTick(view, api)` with a comment
 * on every `api` call. It mines and trains workers but never fights, so it
 * loses to the Rusher: the first thing a visitor fixes.
 */
export const STARTER_BOT = `// Your bot. onTick runs once a tick (10 ticks are one second in the viewer).
// view: what your side sees now. api: the orders you can give.
// The Docs page (/docs) has the rules and the whole API; each api call is also explained below.

var info = null;

// Optional: runs once, before the first tick, with the map and the rules.
function onStart(startInfo) {
  info = startInfo;
}

function onTick(view, api) {
  var base = view.buildings.find(function (b) { return b.type === 'base'; });
  if (!base) return;

  // The ore node nearest to the base (nodes you have seen stay in view.nodes).
  var node = null;
  view.nodes.forEach(function (n) {
    var d = Math.abs(n.x - base.x) + Math.abs(n.y - base.y);
    if (n.amount > 0 && (!node || d < node.d)) node = { id: n.id, d: d };
  });

  view.units.forEach(function (u) {
    if (u.type === 'worker' && u.order.type === 'idle' && node) {
      // api.mine(workerId, nodeId): mine the node, carry the ore home, repeat.
      api.mine(u.id, node.id);
    }
    if (u.type !== 'worker' && u.order.type === 'idle' && view.enemies.length > 0) {
      // api.attack(unitId, enemyId): a marine or brute chases one enemy it can see.
      api.attack(u.id, view.enemies[0].id);
    }
  });

  if (!base.training && view.ore >= 50 && view.units.length < 8) {
    // api.train(buildingId, 'worker' | 'marine' | 'brute'): a base trains workers, a barracks fighters.
    api.train(base.id, 'worker');
  }

  if (view.tick === 1 && info) {
    // api.log(...values): a line in the bot console of practice matches.
    api.log('My base is at', base.x, base.y, 'and the enemy started at', info.enemyStart.x, info.enemyStart.y);
  }

  // Ideas for your next version (each call is explained):
  // api.build(workerId, 'barracks', x, y)  // a worker places and builds a barracks on a free cell
  // api.move(unitId, x, y)                  // walk somewhere, ignoring enemies
  // api.attackMove(unitId, x, y)            // walk there, fighting whatever comes in range
  // api.random(n)                           // a whole number from 0 to n - 1, the same every replay
}
`;

/**
 * The SHA-256 of each starter the page shipped before this one (R6a.2-4). A stored draft that still holds one of them
 * untouched is the starter, not text the visitor typed: at load it becomes the current starter.
 */
export const PAST_STARTER_SHAS: readonly string[] = [
  // Until m6a (f109cd1): "The rules page, /docs, comes in a later version" (D-185).
  '888c795e2e624ddcdda77f588f44652c53fd140a88539397002410422293dc83',
];
