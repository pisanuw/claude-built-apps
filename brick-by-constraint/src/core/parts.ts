/**
 * The parts list (AC-9): one row per kind and colour, with the LDraw part
 * number, the part's description, the colour's name and code and the count,
 * sorted by brick area (largest first), then part number, then colour code.
 * The CSV and the table in the page are made from the same rows.
 */
import { KINDS } from './kinds';
import { countParts } from './metrics';
import { colour } from './palette';
import type { Brick } from './tiling';

export interface PartRow {
  readonly part: string;
  readonly description: string;
  readonly colour: string;
  readonly colourCode: number;
  readonly count: number;
}

const KIND_BY_NAME = new Map(KINDS.map((k) => [k.name, k]));

export function partsList(bricks: readonly Brick[]): PartRow[] {
  return countParts(bricks).map((p) => {
    const kind = KIND_BY_NAME.get(p.kind)!;
    const c = colour(p.colour);
    return { part: kind.part, description: kind.description, colour: c.name, colourCode: c.code, count: p.count };
  });
}

export function partsTotal(rows: readonly PartRow[]): number {
  return rows.reduce((n, r) => n + r.count, 0);
}

export const CSV_HEADER = 'part,description,colour,colour_code,count';

function csvField(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The CSV download: the header, then one line per row, each ending with CRLF (RFC 4180). */
export function partsCsv(rows: readonly PartRow[]): string {
  const lines = [CSV_HEADER, ...rows.map((r) => [r.part, r.description, r.colour, String(r.colourCode), String(r.count)].map(csvField).join(','))];
  return `${lines.join('\r\n')}\r\n`;
}

/** Reads the CSV back into rows (RFC 4180 quoting); throws on a file that is not one of ours. */
export function parsePartsCsv(text: string): PartRow[] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const [header, ...rest] = records;
  if (!header || header.join(',') !== CSV_HEADER) throw new Error('Not a parts list');
  return rest.map((f) => {
    if (f.length !== 5) throw new Error('Not a parts list');
    return { part: f[0], description: f[1], colour: f[2], colourCode: Number(f[3]), count: Number(f[4]) };
  });
}
