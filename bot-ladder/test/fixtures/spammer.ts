/**
 * The spammer fixture (AC-6): every tick it gives every unit a new order and
 * every building a training order, so that every command the rules accept is
 * issued on every tick. Its replay size is recorded in build/DECISIONS.md; it
 * is what AC-35 and AC-88 cap.
 */
export const SPAMMER = `
var flip = 0;
function onTick(view, api) {
  flip = 1 - flip;
  for (var i = 0; i < view.buildings.length; i++) {
    var b = view.buildings[i];
    if (b.done && !b.training) api.train(b.id, b.type === 'base' ? 'worker' : 'marine');
  }
  for (var j = 0; j < view.units.length; j++) {
    var u = view.units[j];
    api.move(u.id, (u.x + (flip ? 1 : 30)) % 32, (u.y + (flip ? 30 : 1)) % 24);
  }
}
`;
