/**
 * The challenge code (SPEC AC-36): a program, and nothing else, as a short text for the link `#/c/<code>`. The code
 * has one spelling per program, so a code is read only if writing its program again gives the same code; anything
 * else (a verdict added, a jar too many, a leading zero, an unknown version) is refused.
 *
 *   code      = "1" "." starts "." stop ("." line){0,3} "." "o" actions
 *   starts    = number ("-" number){0,2}          one to three jars, each 0 to 99
 *   stop      = condition
 *   line      = condition "_" actions
 *   actions   = action ("~" action)?
 *   condition = jar ("e" k | "g" k | "l" k | "v" | "d")   is k, is k or more, is less than k, even, odd
 *   action    = "a" jar k | "t" jar k | "x" jar | "y" jar | "h" jar | "p" jar jar
 *               add, take, double, triple and add 1, halve, pour (from, into)
 *   jar       = "r" | "b" | "g"
 *
 * F6 is "1.5-0.re0.bg3_tb3~ar1.otr1~ab2". Every character is one a URL fragment carries as it is.
 */
import { checkProgram, type Action, type Condition, type Jar, type Program } from './program';

/** The longest code read (AC-36). The longest program the language allows needs about 100 characters. */
export const CODE_MAX = 600;
export const CODE_VERSION = '1';

const JAR_CODE: Record<Jar, string> = { red: 'r', blue: 'b', gold: 'g' };
const CODE_JAR: Record<string, Jar> = { r: 'red', b: 'blue', g: 'gold' };

function conditionCode(c: Condition): string {
  const j = JAR_CODE[c.jar];
  switch (c.op) {
    case 'eq':
      return `${j}e${c.k}`;
    case 'ge':
      return `${j}g${c.k}`;
    case 'lt':
      return `${j}l${c.k}`;
    case 'even':
      return `${j}v`;
    case 'odd':
      return `${j}d`;
  }
}

function actionCode(a: Action): string {
  switch (a.op) {
    case 'add':
      return `a${JAR_CODE[a.jar]}${a.k}`;
    case 'take':
      return `t${JAR_CODE[a.jar]}${a.k}`;
    case 'double':
      return `x${JAR_CODE[a.jar]}`;
    case 'triple':
      return `y${JAR_CODE[a.jar]}`;
    case 'halve':
      return `h${JAR_CODE[a.jar]}`;
    case 'pour':
      return `p${JAR_CODE[a.from]}${JAR_CODE[a.to]}`;
  }
}

const actionsCode = (list: Action[]) => list.map(actionCode).join('~');

/** The code of a valid program. */
export function encodeProgram(p: Program): string {
  return [CODE_VERSION, p.start.join('-'), conditionCode(p.stop), ...p.lines.map((l) => `${conditionCode(l.if)}_${actionsCode(l.do)}`), `o${actionsCode(p.otherwise)}`].join('.');
}

function readCondition(s: string): Condition | null {
  const m = /^([rbg])(?:([egl])([0-9])|([vd]))$/.exec(s);
  if (!m) return null;
  const jar = CODE_JAR[m[1]];
  if (m[4]) return { jar, op: m[4] === 'v' ? 'even' : 'odd' };
  const k = Number(m[3]);
  return { jar, op: m[2] === 'e' ? 'eq' : m[2] === 'g' ? 'ge' : 'lt', k };
}

function readAction(s: string): Action | null {
  const m = /^(?:([at])([rbg])([0-9])|([xyh])([rbg])|p([rbg])([rbg]))$/.exec(s);
  if (!m) return null;
  if (m[1]) return { op: m[1] === 'a' ? 'add' : 'take', jar: CODE_JAR[m[2]], k: Number(m[3]) };
  if (m[4]) return { op: m[4] === 'x' ? 'double' : m[4] === 'y' ? 'triple' : 'halve', jar: CODE_JAR[m[5]] };
  return { op: 'pour', from: CODE_JAR[m[6]], to: CODE_JAR[m[7]] };
}

function readActions(s: string): Action[] | null {
  const parts = s.split('~');
  if (parts.length > 2) return null;
  const out = parts.map(readAction);
  return out.every((a) => a !== null) ? (out as Action[]) : null;
}

/** `raw` with each escape of an unreserved character (`%7E` for `~`, either case) read as that character. */
export const unescapeUnreserved = (raw: string): string =>
  raw.replace(/%([0-9A-Fa-f]{2})/g, (m, hex: string) => {
    const c = String.fromCharCode(parseInt(hex, 16));
    return /^[A-Za-z0-9._~-]$/.test(c) ? c : m;
  });

/**
 * The program of a code, or null when the code is malformed, longer than CODE_MAX, of another version, outside any
 * range or rule of the language (checkProgram), or not the one spelling of its program.
 */
export function decodeProgram(raw: string): Program | null {
  // A tool on the way may have percent-encoded characters that need no encoding (`~` as %7E is the usual one): those
  // escapes are read as their characters, as RFC 3986 says they mean the same; any other escape stays, and fails
  // the grammar (R4.1-3).
  if (typeof raw !== 'string' || raw.length > 3 * CODE_MAX) return null;
  const code = unescapeUnreserved(raw);
  if (code.length > CODE_MAX) return null;
  const parts = code.split('.');
  if (parts.length < 4 || parts.length > 7 || parts[0] !== CODE_VERSION) return null;
  if (!/^\d{1,2}(?:-\d{1,2}){0,2}$/.test(parts[1])) return null;
  const start = parts[1].split('-').map(Number);
  const stop = readCondition(parts[2]);
  const last = parts[parts.length - 1];
  if (!stop || !last.startsWith('o')) return null;
  const otherwise = readActions(last.slice(1));
  if (!otherwise) return null;
  const lines = [];
  for (const part of parts.slice(3, -1)) {
    const m = /^([^_]+)_(.+)$/.exec(part);
    const cond = m && readCondition(m[1]);
    const acts = m && readActions(m[2]);
    if (!cond || !acts) return null;
    lines.push({ if: cond, do: acts });
  }
  const p: Program = { start, stop, lines, otherwise };
  if (checkProgram(p) !== null) return null;
  return encodeProgram(p) === code ? p : null;
}

