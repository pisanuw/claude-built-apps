/** The test fixtures F1 to F9 of SPEC section 2, "Test fixtures". */
import type { Program } from '../src/core/program';

export const F: Record<string, Program> = {
  F1: { start: [12], stop: { jar: 'red', op: 'eq', k: 0 }, lines: [], otherwise: [{ op: 'take', jar: 'red', k: 3 }] },
  F2: {
    start: [27],
    stop: { jar: 'red', op: 'eq', k: 1 },
    lines: [{ if: { jar: 'red', op: 'even' }, do: [{ op: 'halve', jar: 'red' }] }],
    otherwise: [{ op: 'triple', jar: 'red' }],
  },
  F3: {
    start: [5],
    stop: { jar: 'red', op: 'eq', k: 0 },
    lines: [{ if: { jar: 'red', op: 'ge', k: 4 }, do: [{ op: 'take', jar: 'red', k: 3 }] }],
    otherwise: [{ op: 'add', jar: 'red', k: 2 }],
  },
  F4: { start: [1], stop: { jar: 'red', op: 'eq', k: 8 }, lines: [], otherwise: [{ op: 'add', jar: 'red', k: 2 }] },
  F5: {
    start: [3, 0],
    stop: { jar: 'red', op: 'eq', k: 0 },
    lines: [{ if: { jar: 'blue', op: 'ge', k: 3 }, do: [{ op: 'take', jar: 'blue', k: 3 }, { op: 'add', jar: 'red', k: 1 }] }],
    otherwise: [{ op: 'add', jar: 'blue', k: 2 }],
  },
  F6: {
    start: [5, 0],
    stop: { jar: 'red', op: 'eq', k: 0 },
    lines: [{ if: { jar: 'blue', op: 'ge', k: 3 }, do: [{ op: 'take', jar: 'blue', k: 3 }, { op: 'add', jar: 'red', k: 1 }] }],
    otherwise: [{ op: 'take', jar: 'red', k: 1 }, { op: 'add', jar: 'blue', k: 2 }],
  },
  F7: {
    start: [3],
    stop: { jar: 'red', op: 'eq', k: 7 },
    lines: [{ if: { jar: 'red', op: 'odd' }, do: [{ op: 'add', jar: 'red', k: 1 }] }],
    otherwise: [{ op: 'triple', jar: 'red' }],
  },
  F8: {
    start: [2, 1],
    stop: { jar: 'red', op: 'eq', k: 0 },
    lines: [{ if: { jar: 'blue', op: 'even' }, do: [{ op: 'halve', jar: 'blue' }, { op: 'add', jar: 'red', k: 2 }] }],
    otherwise: [{ op: 'add', jar: 'blue', k: 3 }],
  },
  F9: { start: [1], stop: { jar: 'red', op: 'eq', k: 0 }, lines: [], otherwise: [{ op: 'double', jar: 'red' }] },
};
