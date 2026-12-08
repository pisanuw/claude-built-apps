/**
 * What a bot is given, in one text for the /docs page (AC-79) and the agent file (AC-71), so the two cannot drift:
 * the fields of `onTick`'s `view` and of `onStart`'s `info`, as `src/core/view.ts` builds them (`buildView`,
 * `startInfo`). It lives here, not in `src/core/` (backend-hub's build filter); `test/m6-docs.test.ts` fails when a
 * field of either is missing from it (R6a.1-1).
 */

export interface Field {
  name: string;
  doc: string;
  /** The fields of each item, for an object or a list of objects. */
  parts?: readonly string[];
}

export const VIEW_FIELDS: readonly Field[] = [
  { name: 'tick', doc: 'the tick number, from 0' },
  { name: 'side', doc: 'your side, "a" or "b"' },
  { name: 'ore', doc: 'the ore you have' },
  { name: 'supply', doc: 'units used and the most you may have', parts: ['used', 'max'] },
  { name: 'units', doc: 'your units, each with its current order (its type and where or what it targets) and, for a worker, the ore it carries', parts: ['id', 'type', 'x', 'y', 'hp', 'order', 'carry'] },
  {
    name: 'buildings',
    doc: 'your buildings, each with whether it is finished, its build progress, and what it is training (the unit type and the ticks left) or null',
    parts: ['id', 'type', 'x', 'y', 'hp', 'done', 'progress', 'training'],
  },
  { name: 'enemies', doc: 'the enemy units and buildings you can see now', parts: ['id', 'type', 'x', 'y', 'hp'] },
  { name: 'nodes', doc: 'the ore nodes you can see or remember, with the amount left when last seen, whether you see it now, and the tick you last saw it', parts: ['id', 'x', 'y', 'amount', 'visible', 'seenAt'] },
];

export const INFO_FIELDS: readonly Field[] = [
  { name: 'side', doc: 'your side, "a" or "b"' },
  { name: 'map', doc: 'the map: its id, name, size and walls (one string a row, "#" for a wall)', parts: ['id', 'name', 'width', 'height', 'walls'] },
  { name: 'start', doc: 'where your base is', parts: ['x', 'y'] },
  { name: 'enemyStart', doc: "where the enemy's base is", parts: ['x', 'y'] },
  { name: 'rules', doc: 'the tick cap, the units cap, and the units and buildings of the rules table', parts: ['tickCap', 'maxUnitsPerPlayer', 'units', 'buildings'] },
];

/** "`supply` (`used`, `max`): units used and ..." */
export function fieldText(f: Field): string {
  return `\`${f.name}\`${f.parts ? ` (${f.parts.map((p) => `\`${p}\``).join(', ')})` : ''}: ${f.doc}`;
}

/** The agent file's paragraph on what a bot is given (AC-71), from the same fields. */
export function ioParagraph(): string {
  return [
    '`onStart(info)` (optional) runs once before the first tick. `info` has:',
    ...INFO_FIELDS.map((f) => `- ${fieldText(f)}.`),
    '',
    '`onTick(view, api)` runs every tick with what your side knows at the tick\'s start. `view` has:',
    ...VIEW_FIELDS.map((f) => `- ${fieldText(f)}.`),
  ].join('\n');
}
