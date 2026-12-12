/**
 * The keyboard keys of the page, in one table (AC-75): each view's handler reads its keys from here, and the About
 * page prints the same table, so the documentation cannot drift from what the keys do.
 *
 * `keys` are `KeyboardEvent.key` values. A key with `ctrl` is pressed with Ctrl (or Cmd on a Mac), and with `shift`
 * also with Shift.
 */
export interface KeyRow {
  readonly where: string;
  readonly keys: readonly string[];
  readonly ctrl?: boolean;
  readonly shift?: boolean;
  readonly does: string;
}

export const KEYS = {
  /** CR-5: the "Start from" list closes, and the focus goes back to its button (AC-84 (f), AC-75). */
  startClose: { where: 'The "Start from" list', keys: ['Escape'], does: 'Close the list' },
  undo: { where: 'Anywhere but a text box', keys: ['z'], ctrl: true, does: 'Undo' },
  redo: { where: 'Anywhere but a text box', keys: ['z'], ctrl: true, shift: true, does: 'Redo' },
  /** In the order left, right, up (north), down (south). */
  drawMove: { where: 'The draw grid', keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], does: 'Move to the next cell' },
  drawUse: { where: 'The draw grid', keys: [' ', 'Enter'], does: 'Paint, erase or fill the cell, with the tool chosen' },
  drawLayerUp: { where: 'The draw editor', keys: [']'], does: 'Go one layer up' },
  drawLayerDown: { where: 'The draw editor', keys: ['['], does: 'Go one layer down' },
  layerUp: { where: 'The layer view', keys: ['PageUp'], does: 'Show the layer above' },
  layerDown: { where: 'The layer view', keys: ['PageDown'], does: 'Show the layer below' },
  isoLeft: { where: 'The 3D view (four turns)', keys: ['ArrowLeft'], does: 'Turn left' },
  isoRight: { where: 'The 3D view (four turns)', keys: ['ArrowRight'], does: 'Turn right' },
  turnTurn: { where: 'The turning view', keys: ['ArrowLeft', 'ArrowRight'], does: 'Turn the model' },
  turnTilt: { where: 'The turning view', keys: ['ArrowUp', 'ArrowDown'], does: 'Tilt the model: Up shows more of the top' },
  tabsMove: { where: 'The tabs', keys: ['ArrowLeft', 'ArrowRight'], does: 'Go to the tab before or after' },
  tabsEnds: { where: 'The tabs', keys: ['Home', 'End'], does: 'Go to the first or the last tab' },
  stepsMove: { where: 'The Steps tab', keys: ['ArrowLeft', 'ArrowRight'], does: 'Go to the step before or after' },
  stepsEnds: { where: 'The Steps tab', keys: ['Home', 'End'], does: 'Go to the first or the last step' },
} as const satisfies Record<string, KeyRow>;

export type KeyId = keyof typeof KEYS;

/** The rows in the order the About page shows them. */
export const KEY_TABLE: readonly KeyRow[] = Object.values(KEYS);

/** True when the event is one of the row's keys with its modifiers (Ctrl or Cmd for `ctrl`). */
export function isKey(id: KeyId, e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): boolean {
  const row: KeyRow = KEYS[id];
  const key = row.ctrl ? e.key.toLowerCase() : e.key;
  if (!row.keys.includes(key)) return false;
  if (row.ctrl) return (e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey === Boolean(row.shift);
  return true;
}

/** The index of the event's key in the row (`drawMove`'s directions), or -1. */
export const keyIndex = (id: KeyId, key: string): number => (KEYS[id].keys as readonly string[]).indexOf(key);

const NAMES: Readonly<Record<string, string>> = {
  ' ': 'Space',
  ArrowLeft: 'Left arrow',
  ArrowRight: 'Right arrow',
  ArrowUp: 'Up arrow',
  ArrowDown: 'Down arrow',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/** The keys of a row as people read them: "Ctrl+Shift+Z", "Left arrow or Right arrow". */
export function keyWords(row: KeyRow): string {
  const one = (k: string) => {
    const name = NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k);
    return row.ctrl ? `Ctrl+${row.shift ? 'Shift+' : ''}${name}` : name;
  };
  return row.keys.map(one).join(' or ');
}
