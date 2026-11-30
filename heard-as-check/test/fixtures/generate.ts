/**
 * The fixture generator (SPEC section 4, AC-3): tagged PDFs with known
 * structure and known faults, written byte for byte the same on every run
 * (no dates, no compression, no random state but a seeded xorshift).
 *
 * Milestone 1 makes the eight fixtures the spike uses: basic, roles,
 * five-pages, stress, big-tree, rtl-reversed, good-rtl and control-rowspan.
 * Each later milestone adds the fixtures it first uses, with their veraPDF
 * entries in veraPDF.json, before any golden file depends on them.
 *
 * Text is drawn with one Type 3 font whose glyphs are plain boxes and whose
 * ToUnicode map gives the text: Type 3 glyph programs live in the file, so
 * the PDFs embed every font (PDF/UA-1, 7.21.4.1) without a font file in the
 * repository (DECISIONS.md D-11). The text a reader gets is the ToUnicode text.
 *
 * Run: `npm run fixtures` (writes test/fixtures/out/*.pdf, which git ignores).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ---- The document model -------------------------------------------------------

/** A line of text (one marked-content sequence). `visual`: stored right to left (glyphs reversed). */
export interface TextLeaf {
  text: string;
  visual?: boolean;
  /** Draws the text this many times, one show-text operator each, on one line (many-glyphs.pdf). */
  repeat?: number;
  /** Drawn outside any marked content and not as an artifact (untagged-text.pdf, AC-41). */
  untagged?: boolean;
}
export interface ImageLeaf {
  /** `zeros`: an all-black image stored with RunLengthDecode, small in the file and large decoded (memory-bomb.pdf). */
  image: { width: number; height: number; seed: number; drawWidth?: number; zeros?: boolean };
}
export interface LinkLeaf {
  /** `appearance`: text the annotation's appearance stream draws (S3-5: it is not the page's own content). */
  link: { text: string; uri: string; appearance?: string };
}
export type Leaf = TextLeaf | ImageLeaf | LinkLeaf;

/** A structure element. */
export interface SNode {
  role: string;
  alt?: string;
  actualText?: string;
  lang?: string;
  /** Table attributes (owner /Table): Scope, RowSpan, ColSpan. */
  table?: { Scope?: 'Column' | 'Row' | 'Both'; RowSpan?: number; ColSpan?: number };
  newPage?: boolean;
  kids: (SNode | Leaf)[];
}

export interface Layout {
  /** Font size of body text, and of H1..H3. */
  size: number;
  lead: number;
  columns: number;
}

/** Objects a fixture adds beside the tagged content (hostile.pdf): catalog entries, and resources and operators on the first page. */
export interface Extra {
  catalog?: string;
  pageResources?: string;
  pageOps?: string;
}

export interface FixtureDoc {
  title: string;
  lang: string;
  layout?: Partial<Layout>;
  root: SNode;
  /** No structure tree, no marked content, not marked (no-tags.pdf). */
  untagged?: boolean;
  /** Reorders a page's content operators after drawing (order-swap.pdf: content order differs from structure order). */
  reorder?: (ops: string[], page: number) => string[];
  extra?: (alloc: () => number, set: (n: number, body: string | Buffer) => void) => Extra;
}

const isNode = (k: SNode | Leaf): k is SNode => (k as SNode).role !== undefined;

// ---- The font -------------------------------------------------------------------

const HEBREW_FIRST = 0x05d0;
const HEBREW_COUNT = 27;
const HEBREW_CODE = 160;
/** Arabic letters U+0621 to U+064A (milestone 3, lang-span.pdf). Only a document that draws one gets these glyphs, so the earlier fixtures keep their bytes. */
const ARABIC_FIRST = 0x0621;
const ARABIC_COUNT = 42;
const ARABIC_CODE = 192;

/** Character code of a Unicode character in the fixture font, or an error. */
export function codeOf(ch: string): number {
  const u = ch.codePointAt(0)!;
  if (u >= 32 && u <= 126) return u;
  if (u >= HEBREW_FIRST && u < HEBREW_FIRST + HEBREW_COUNT) return HEBREW_CODE + (u - HEBREW_FIRST);
  if (u === 0x2022) return 127; // bullet
  if (u >= ARABIC_FIRST && u < ARABIC_FIRST + ARABIC_COUNT) return ARABIC_CODE + (u - ARABIC_FIRST);
  throw new Error(`The fixture font has no glyph for U+${u.toString(16).toUpperCase().padStart(4, '0')}`);
}

function unicodeOf(code: number): number {
  if (code === 127) return 0x2022;
  if (code >= ARABIC_CODE) return ARABIC_FIRST + (code - ARABIC_CODE);
  if (code >= HEBREW_CODE) return HEBREW_FIRST + (code - HEBREW_CODE);
  return code;
}

const BASE_CODES = [...Array.from({ length: 96 }, (_, i) => 32 + i), ...Array.from({ length: HEBREW_COUNT }, (_, i) => HEBREW_CODE + i)];
const ARABIC_CODES = Array.from({ length: ARABIC_COUNT }, (_, i) => ARABIC_CODE + i);
const GLYPH_WIDTH = 600;

// ---- PDF syntax helpers ---------------------------------------------------------

/** A text string as UTF-16BE hex with a byte order mark. */
export function pdfText(s: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));

/** xorshift32: the image bytes of a seed, the same on every run. */
function noise(bytes: number, seed: number): Buffer {
  const b = Buffer.alloc(bytes);
  let x = seed >>> 0 || 0x9e3779b9;
  for (let i = 0; i < bytes; i++) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    b[i] = x & 0xff;
  }
  return b;
}

// ---- Writing -------------------------------------------------------------------

interface McRef {
  page: number;
  mcid: number;
}
interface ElemRec {
  node: SNode;
  obj: number;
  parent: number;
  page: number | null;
  kids: ({ elem: ElemRec } | { mc: McRef } | { annot: number; page: number })[];
}
interface PageRec {
  ops: string[];
  mcParents: number[]; // element object number per MCID
  images: { name: string; obj: number }[];
  annots: { obj: number; elem: number; rect: number[]; uri: string; contents: string; ap?: number }[];
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;

const HEADING_SIZE: Record<string, number> = { H1: 2, H2: 1.6, H3: 1.3 };

/** Writes one fixture document; the same input gives the same bytes. */
export function writePdf(doc: FixtureDoc): Buffer {
  const layout: Layout = { size: 11, lead: 1.4, columns: 1, ...doc.layout };
  const bodies = new Map<number, string | Buffer>();
  let nextObj = 1;
  const alloc = () => nextObj++;

  const CATALOG = alloc();
  const PAGES = alloc();
  const STRUCT_ROOT = alloc();
  const METADATA = alloc();
  const FONT = alloc();
  const TOUNICODE = alloc();
  const ENCODING = alloc();
  const GLYPH_BOX = alloc();
  const GLYPH_SPACE = alloc();

  const pages: PageRec[] = [];
  const pageObjs: number[] = [];
  const elems: ElemRec[] = [];
  const colWidth = (PAGE_W - 2 * MARGIN) / layout.columns;
  let col = 0;
  let y = 0;
  let page: PageRec | null = null;

  const newPage = () => {
    page = { ops: [], mcParents: [], images: [], annots: [] };
    pages.push(page);
    pageObjs.push(alloc());
    col = 0;
    y = PAGE_H - MARGIN;
  };
  const room = (h: number) => {
    if (!page) newPage();
    if (y - h < MARGIN) {
      col += 1;
      if (col >= layout.columns) newPage();
      else y = PAGE_H - MARGIN;
    }
  };
  const x0 = () => MARGIN + col * colWidth;

  let arabic = false;
  const encodeLine = (leaf: TextLeaf) => {
    const chars = [...leaf.text];
    if (leaf.visual) chars.reverse();
    if (chars.some((c) => codeOf(c) >= ARABIC_CODE)) arabic = true;
    return `<${chars.map((c) => codeOf(c).toString(16).toUpperCase().padStart(2, '0')).join('')}>`;
  };

  const tagOf = (role: string) => (/^[A-Za-z][A-Za-z0-9]*$/.test(role) ? role : 'Span');

  const mark = (elem: ElemRec): McRef => {
    const p = page!;
    const mcid = p.mcParents.length;
    p.mcParents.push(elem.obj);
    const ref = { page: pages.length - 1, mcid };
    if (elem.page === null) elem.page = ref.page;
    elem.kids.push({ mc: ref });
    return ref;
  };

  const drawText = (elem: ElemRec, leaf: TextLeaf, x: number, size: number) => {
    const show = leaf.repeat ? `${encodeLine(leaf)}Tj `.repeat(leaf.repeat).trimEnd() : `${encodeLine(leaf)} Tj`;
    if (doc.untagged || leaf.untagged) {
      page!.ops.push(`BT /F1 ${num(size)} Tf ${num(x)} ${num(y)} Td ${show} ET`);
      return;
    }
    const ref = mark(elem);
    page!.ops.push(`/${tagOf(elem.node.role)} <</MCID ${ref.mcid}>> BDC BT /F1 ${num(size)} Tf ${num(x)} ${num(y)} Td ${show} ET EMC`);
  };

  const sizeFor = (role: string) => layout.size * (HEADING_SIZE[role] ?? 1);

  const leafHeight = (leaf: Leaf, size: number) => {
    if ('image' in leaf) {
      const w = leaf.image.drawWidth ?? Math.min(leaf.image.width, colWidth - 8);
      return (w * leaf.image.height) / leaf.image.width + size * layout.lead;
    }
    return size * layout.lead;
  };

  const drawLeaf = (elem: ElemRec, leaf: Leaf, indent: number) => {
    const size = sizeFor(elem.node.role);
    room(leafHeight(leaf, size));
    const x = x0() + indent;
    if ('image' in leaf) {
      const { width, height, seed } = leaf.image;
      const w = leaf.image.drawWidth ?? Math.min(width, colWidth - 8);
      const h = (w * height) / width;
      y -= h;
      const obj = alloc();
      const data = leaf.image.zeros ? runLengthZeros(width * height * 3) : noise(width * height * 3, seed);
      bodies.set(obj, Buffer.concat([
        Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8${leaf.image.zeros ? ' /Filter /RunLengthDecode' : ''} /Length ${data.length} >>\nstream\n`, 'latin1'),
        data,
        Buffer.from('\nendstream', 'latin1'),
      ]));
      const name = `Im${page!.images.length}`;
      page!.images.push({ name, obj });
      const ref = mark(elem);
      page!.ops.push(`/${tagOf(elem.node.role)} <</MCID ${ref.mcid}>> BDC q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /${name} Do Q EMC`);
      y -= size * (layout.lead - 1);
      return;
    }
    y -= size * layout.lead;
    if ('link' in leaf) {
      drawText(elem, { text: leaf.link.text }, x, size);
      const obj = alloc();
      const w = [...leaf.link.text].length * size * (GLYPH_WIDTH / 1000);
      let ap: number | undefined;
      if (leaf.link.appearance) {
        ap = alloc();
        const draw = Buffer.from(`BT /F1 ${num(size)} Tf 0 2 Td ${encodeLine({ text: leaf.link.appearance })} Tj ET`, 'latin1');
        bodies.set(ap, Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Form /BBox [0 0 ${num(w)} ${num(size + 2)}] /Resources << /Font << /F1 ${FONT} 0 R >> >> /Length ${draw.length} >>\nstream\n`, 'latin1'), draw, Buffer.from('\nendstream', 'latin1')]));
      }
      page!.annots.push({ obj, elem: elem.obj, rect: [x, y - 2, x + w, y + size], uri: leaf.link.uri, contents: leaf.link.text, ap });
      elem.kids.push({ annot: obj, page: pages.length - 1 });
      return;
    }
    drawText(elem, leaf, x, size);
  };

  const walk = (node: SNode, parentObj: number, indent: number): ElemRec => {
    if (node.newPage && page && (page as PageRec).ops.length > 0) newPage();
    const elem: ElemRec = { node, obj: alloc(), parent: parentObj, page: null, kids: [] };
    elems.push(elem);
    if (node.role === 'TR') {
      // The row's cells side by side on one line.
      const cells = node.kids.filter(isNode);
      const size = layout.size;
      room(size * layout.lead);
      y -= size * layout.lead;
      const cellW = (colWidth - 8) / Math.max(cells.length, 1);
      cells.forEach((cell, i) => {
        const ce: ElemRec = { node: cell, obj: alloc(), parent: elem.obj, page: null, kids: [] };
        elems.push(ce);
        elem.kids.push({ elem: ce });
        for (const leaf of cell.kids) {
          if (isNode(leaf)) throw new Error('A table cell holds text only in the fixtures');
          drawText(ce, leaf as TextLeaf, x0() + i * cellW, size);
        }
      });
      if (elem.page === null) elem.page = pages.length - 1;
      return elem;
    }
    const childIndent = node.role === 'L' ? indent + 12 : indent;
    for (const k of node.kids) {
      if (isNode(k)) elem.kids.push({ elem: walk(k, elem.obj, childIndent) });
      else drawLeaf(elem, k, indent);
    }
    if (elem.page === null) elem.page = Math.max(pages.length - 1, 0);
    return elem;
  };

  newPage();
  const top = walk(doc.root, STRUCT_ROOT, 0);
  const extra = doc.extra ? doc.extra(alloc, (n, body) => bodies.set(n, body)) : {};
  if (extra.pageOps) pages[0].ops.push(extra.pageOps);

  // Structure elements.
  for (const e of elems) {
    const k = e.kids.map((kid) => {
      if ('elem' in kid) return `${kid.elem.obj} 0 R`;
      if ('mc' in kid) return kid.mc.page === e.page ? String(kid.mc.mcid) : `<< /Type /MCR /Pg ${pageObjs[kid.mc.page]} 0 R /MCID ${kid.mc.mcid} >>`;
      return `<< /Type /OBJR /Pg ${pageObjs[kid.page]} 0 R /Obj ${kid.annot} 0 R >>`;
    });
    const n = e.node;
    let s = `<< /S /${n.role} /P ${e.parent} 0 R`;
    if (e.page !== null && pageObjs[e.page]) s += ` /Pg ${pageObjs[e.page]} 0 R`;
    if (n.lang) s += ` /Lang ${pdfText(n.lang)}`;
    if (n.alt !== undefined) s += ` /Alt ${pdfText(n.alt)}`;
    if (n.actualText !== undefined) s += ` /ActualText ${pdfText(n.actualText)}`;
    if (n.table) {
      const parts = Object.entries(n.table).map(([key, v]) => (typeof v === 'number' ? `/${key} ${v}` : `/${key} /${v}`));
      s += ` /A << /O /Table ${parts.join(' ')} >>`;
    }
    s += ` /K [${k.join(' ')}] >>`;
    bodies.set(e.obj, s);
  }

  // Pages, their content, annotations and the parent tree.
  const nums: string[] = [];
  pages.forEach((p, i) => nums.push(`${i} [${p.mcParents.map((o) => `${o} 0 R`).join(' ')}]`));
  let annotKey = pages.length;
  pages.forEach((p, i) => {
    const content = Buffer.from((doc.reorder ? doc.reorder(p.ops, i) : p.ops).join('\n'), 'latin1');
    const contentObj = alloc();
    bodies.set(contentObj, Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`, 'latin1'), content, Buffer.from('\nendstream', 'latin1')]));
    const annotRefs: string[] = [];
    for (const a of p.annots) {
      const key = annotKey++;
      nums.push(`${key} ${a.elem} 0 R`);
      bodies.set(
        a.obj,
        `<< /Type /Annot /Subtype /Link /Rect [${a.rect.map(num).join(' ')}] /Border [0 0 0] /F 4 /P ${pageObjs[i]} 0 R /StructParent ${key} /Contents ${pdfText(a.contents)}${a.ap ? ` /AP << /N ${a.ap} 0 R >>` : ''} /A << /S /URI /URI (${a.uri}) >> >>`,
      );
      annotRefs.push(`${a.obj} 0 R`);
    }
    const xobjects = p.images.length ? ` /XObject << ${p.images.map((im) => `/${im.name} ${im.obj} 0 R`).join(' ')} >>` : '';
    const more = i === 0 && extra.pageResources ? ` ${extra.pageResources}` : '';
    bodies.set(
      pageObjs[i],
      `<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${FONT} 0 R${more} >>${xobjects} >> /Contents ${contentObj} 0 R${doc.untagged ? '' : ` /StructParents ${i}`} /Tabs /S${annotRefs.length ? ` /Annots [${annotRefs.join(' ')}]` : ''} >>`,
    );
  });
  const PARENT_TREE = alloc();
  bodies.set(PARENT_TREE, `<< /Nums [${nums.join(' ')}] >>`);

  const tagged = doc.untagged ? '' : ` /StructTreeRoot ${STRUCT_ROOT} 0 R /MarkInfo << /Marked true >>`;
  bodies.set(CATALOG, `<< /Type /Catalog /Pages ${PAGES} 0 R${tagged} /Lang ${pdfText(doc.lang)} /ViewerPreferences << /DisplayDocTitle true >> /Metadata ${METADATA} 0 R${extra.catalog ? ` ${extra.catalog}` : ''} >>`);
  bodies.set(PAGES, `<< /Type /Pages /Kids [${pageObjs.map((o) => `${o} 0 R`).join(' ')}] /Count ${pageObjs.length} >>`);
  // An untagged document keeps its (unreferenced) tree objects out: they are written as empty dictionaries.
  if (doc.untagged) for (const o of [STRUCT_ROOT, PARENT_TREE, ...elems.map((e) => e.obj)]) bodies.set(o, '<< >>');
  else bodies.set(STRUCT_ROOT, `<< /Type /StructTreeRoot /K [${top.obj} 0 R] /ParentTree ${PARENT_TREE} 0 R /ParentTreeNextKey ${annotKey} >>`);

  const xmlTitle = doc.title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const xmp = Buffer.from(
    `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdfuaid:part>1</pdfuaid:part><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xmlTitle}</rdf:li></rdf:Alt></dc:title><pdf:Producer>Heard-As Check fixture generator</pdf:Producer></rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>`,
    'utf8',
  );
  bodies.set(METADATA, Buffer.concat([Buffer.from(`<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n`, 'latin1'), xmp, Buffer.from('\nendstream', 'latin1')]));

  // The font.
  const CODES = arabic ? [...BASE_CODES, ...ARABIC_CODES] : BASE_CODES;
  const box = Buffer.from(`${GLYPH_WIDTH} 0 40 0 560 700 d1\n40 0 520 700 re f`, 'latin1');
  bodies.set(GLYPH_BOX, Buffer.concat([Buffer.from(`<< /Length ${box.length} >>\nstream\n`, 'latin1'), box, Buffer.from('\nendstream', 'latin1')]));
  const space = Buffer.from(`${GLYPH_WIDTH} 0 d0`, 'latin1');
  bodies.set(GLYPH_SPACE, Buffer.concat([Buffer.from(`<< /Length ${space.length} >>\nstream\n`, 'latin1'), space, Buffer.from('\nendstream', 'latin1')]));
  const first = CODES[0];
  const last = CODES[CODES.length - 1];
  const widths = Array.from({ length: last - first + 1 }, (_, i) => (CODES.includes(first + i) ? GLYPH_WIDTH : 0));
  const diffs: string[] = [];
  let prev = -2;
  for (const c of CODES) {
    if (c !== prev + 1) diffs.push(String(c));
    diffs.push(`/g${c}`);
    prev = c;
  }
  bodies.set(ENCODING, `<< /Type /Encoding /Differences [${diffs.join(' ')}] >>`);
  const charProcs = CODES.map((c) => `/g${c} ${c === 32 ? GLYPH_SPACE : GLYPH_BOX} 0 R`).join(' ');
  bodies.set(
    FONT,
    `<< /Type /Font /Subtype /Type3 /Name /F1 /FontBBox [0 0 ${GLYPH_WIDTH} 700] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << ${charProcs} >> /Encoding ${ENCODING} 0 R /FirstChar ${first} /LastChar ${last} /Widths [${widths.join(' ')}] /Resources << >> /ToUnicode ${TOUNICODE} 0 R >>`,
  );
  const blocks: string[] = [];
  for (let i = 0; i < CODES.length; i += 100) {
    const part = CODES.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.map((c) => `<${c.toString(16).toUpperCase().padStart(2, '0')}> <${unicodeOf(c).toString(16).toUpperCase().padStart(4, '0')}>`).join('\n')}\nendbfchar`);
  }
  const cmap = Buffer.from(
    `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n${blocks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
    'latin1',
  );
  bodies.set(TOUNICODE, Buffer.concat([Buffer.from(`<< /Length ${cmap.length} >>\nstream\n`, 'latin1'), cmap, Buffer.from('\nendstream', 'latin1')]));

  // Serialise.
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let offset = parts[0].length;
  const offsets: number[] = [];
  for (let n = 1; n < nextObj; n++) {
    const body = bodies.get(n);
    if (body === undefined) throw new Error(`object ${n} has no body`);
    const chunk = Buffer.concat([Buffer.from(`${n} 0 obj\n`, 'latin1'), typeof body === 'string' ? Buffer.from(body, 'latin1') : body, Buffer.from('\nendobj\n', 'latin1')]);
    offsets[n] = offset;
    parts.push(chunk);
    offset += chunk.length;
  }
  const id = createHash('sha256').update(Buffer.concat(parts)).digest('hex').slice(0, 32).toUpperCase();
  let xref = `xref\n0 ${nextObj}\n0000000000 65535 f \n`;
  for (let n = 1; n < nextObj; n++) xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${nextObj} /Root ${CATALOG} 0 R /ID [<${id}> <${id}>] >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}

/** `bytes` zero bytes as RunLengthDecode data: runs of 128 (two bytes each), then the end mark. */
function runLengthZeros(bytes: number): Buffer {
  const runs = Math.floor(bytes / 128);
  const rest = bytes % 128;
  const out = Buffer.alloc(runs * 2 + (rest ? 2 : 0) + 1);
  let o = 0;
  for (let i = 0; i < runs; i++) {
    out[o++] = 129; // 257 - 129 = 128 copies of the next byte
    out[o++] = 0;
  }
  if (rest === 1) {
    out[o++] = 0; // a literal run of one byte
    out[o++] = 0;
  } else if (rest) {
    out[o++] = 257 - rest;
    out[o++] = 0;
  }
  out[o++] = 128; // end of data
  return out.subarray(0, o);
}

// ---- Files the tree writer cannot make: a deep tree, and an encrypted file --------

/** Serialises numbered object bodies with an xref table and the given trailer entries. */
function serialise(bodies: (string | Buffer)[], trailer: string): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let offset = parts[0].length;
  const offsets: number[] = [];
  bodies.forEach((body, i) => {
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), typeof body === 'string' ? Buffer.from(body, 'latin1') : body, Buffer.from('\nendobj\n', 'latin1')]);
    offsets.push(offset);
    parts.push(chunk);
    offset += chunk.length;
  });
  let xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${bodies.length + 1} ${trailer} >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(parts);
}

const stream = (dict: string, data: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]);

/**
 * deep-tree.pdf (AC-21): a structure tree nested `depth` deep, Document then
 * Div after Div, with one paragraph at the bottom, and a `/K` cycle: the
 * fifth Div also lists the second as a kid. Written without recursion.
 */
export function deepTreePdf(depth: number): Buffer {
  // 1 catalog, 2 pages, 3 page, 4 content, 5 font, 6 struct root, 7 parent tree, 8.. elements (8 = Document, last = P).
  const FIRST = 8;
  const last = FIRST + depth; // the P
  const bodies: (string | Buffer)[] = [];
  bodies.push(`<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 6 0 R /MarkInfo << /Marked true >> /Lang ${pdfText('en')} >>`);
  bodies.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  bodies.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R /StructParents 0 /Tabs /S >>`);
  bodies.push(stream('', Buffer.from('/P <</MCID 0>> BDC BT /F1 12 Tf 72 720 Td (The paragraph at the bottom of a deep tree.) Tj ET EMC', 'latin1')));
  bodies.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  bodies.push(`<< /Type /StructTreeRoot /K [${FIRST} 0 R] /ParentTree 7 0 R /ParentTreeNextKey 1 >>`);
  bodies.push(`<< /Nums [0 [${last} 0 R]] >>`);
  for (let n = FIRST; n < last; n++) {
    const parent = n === FIRST ? 6 : n - 1;
    const role = n === FIRST ? 'Document' : 'Div';
    const kids = n === FIRST + 4 ? `${n + 1} 0 R ${FIRST + 1} 0 R` : `${n + 1} 0 R`;
    bodies.push(`<< /S /${role} /P ${parent} 0 R /K [${kids}] >>`);
  }
  bodies.push(`<< /S /P /P ${last - 1} 0 R /Pg 3 0 R /K [0] >>`);
  const id = createHash('sha256').update(String(depth)).digest('hex').slice(0, 32).toUpperCase();
  return serialise(bodies, `/Root 1 0 R /ID [<${id}> <${id}>]`);
}

/** RC4, for the Standard security handler's revision 2 (password.pdf). */
function rc4(key: Buffer, data: Buffer): Buffer {
  const S = Array.from({ length: 256 }, (_, i) => i);
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
  }
  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + S[i]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

const PDF_PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest();

/**
 * password.pdf (AC-17): one page, encrypted with the Standard security
 * handler, revision 2 (40-bit RC4), user password "user", owner password
 * "owner". A viewer must ask for the password before it can read anything.
 * With `user` set to "" it opens without asking, and is read like any other
 * file (AC-17, CR-6; made by the image test, not a fixture of its own).
 */
export function passwordPdf(user = 'user'): Buffer {
  const pad = (pw: string) => Buffer.concat([Buffer.from(pw, 'latin1'), PDF_PAD]).subarray(0, 32);
  const id = createHash('sha256').update('password.pdf').digest().subarray(0, 16);
  const O = rc4(md5(pad('owner')).subarray(0, 5), pad(user));
  const P = -44;
  const p = Buffer.alloc(4);
  p.writeInt32LE(P);
  const key = md5(pad(user), O, p, id).subarray(0, 5);
  const U = rc4(key, PDF_PAD);
  const objKey = (n: number) => md5(key, Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0])).subarray(0, 10);
  const content = rc4(objKey(4), Buffer.from('BT /F1 12 Tf 72 720 Td (This text needs the password.) Tj ET', 'latin1'));
  const bodies: (string | Buffer)[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    stream('', content),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex').toUpperCase()}> /U <${U.toString('hex').toUpperCase()}> /P ${P} >>`,
  ];
  const hex = id.toString('hex').toUpperCase();
  return serialise(bodies, `/Root 1 0 R /Encrypt 6 0 R /ID [<${hex}> <${hex}>]`);
}

// ---- The fixtures ----------------------------------------------------------------

const t = (text: string): TextLeaf => ({ text });
const P = (text: string): SNode => ({ role: 'P', kids: [t(text)] });
const H = (level: number, text: string, newPage = false): SNode => ({ role: `H${level}`, newPage, kids: [t(text)] });
const TH = (text: string): SNode => ({ role: 'TH', table: { Scope: 'Column' }, kids: [t(text)] });
const TD = (text: string, table?: SNode['table']): SNode => ({ role: 'TD', table, kids: [t(text)] });
const TR = (...cells: SNode[]): SNode => ({ role: 'TR', kids: cells });
const table = (head: string[], rows: string[][]): SNode => ({ role: 'Table', kids: [TR(...head.map(TH)), ...rows.map((r) => TR(...r.map((c) => TD(c))))] });
const list = (items: string[]): SNode => ({
  role: 'L',
  kids: items.map((i) => ({ role: 'LI', kids: [{ role: 'Lbl', kids: [t('•')] }, { role: 'LBody', kids: [t(i)] }] })),
});
const figure = (alt: string | undefined, seed: number, width = 96, height = 64, drawWidth?: number): SNode => ({
  role: 'Figure',
  alt,
  kids: [{ image: { width, height, seed, drawWidth } }],
});
const doc = (title: string, kids: SNode[], extra: Partial<FixtureDoc> = {}): FixtureDoc => ({ title, lang: 'en', root: { role: 'Document', kids }, ...extra });

/** As doc(), with the language also on the Document element (milestone 3's fixtures). */
const docEn = (title: string, kids: SNode[], extra: Partial<FixtureDoc> = {}): FixtureDoc => ({ title, lang: 'en', root: { role: 'Document', lang: 'en', kids }, ...extra });

/** A page footer drawn as an artifact (milestone 4: Artifact text is left out of the comparison, AC-37, AC-40). */
const footerArtifact = (text: string): Partial<FixtureDoc> => ({ extra: () => ({ pageOps: `/Artifact BMC BT /F1 9 Tf 54 30 Td (${text}) Tj ET EMC` }) });

/** The text of one table cell drawn outside any structure element (untagged-text.pdf). */
const TDuntagged = (text: string): SNode => ({ role: 'TD', kids: [{ text, untagged: true }] });

/** "Peace" in Arabic, logical order. */
export const ARABIC_WORD = 'سلام';

/** "Hello world" in Hebrew, logical order. */
export const HEBREW_LINE = 'שלום עולם';

/** big-tree's paragraph count: both trees together just under the 24,700-node cap (24,630 nodes; CR-3, DECISIONS.md D-17). */
export const BIG_TREE_PARAGRAPHS = 4_100;
/** stress.pdf's figure size: 60 pages and just under 10 MB in all. */
export const STRESS_IMAGE = { width: 230, height: 230 };

/** big-tree with `n` paragraphs (the spike tries several sizes). */
export function bigTreeDoc(n: number): FixtureDoc {
  return doc('Big tree', [H(1, 'Big tree'), ...Array.from({ length: n }, (_, i): SNode => P(`p${i}`))], { layout: { size: 2, lead: 1.25, columns: 12 } });
}

export interface Fixture {
  name: string;
  /** veraPDF's PDF/UA-1 check must pass (AC-3); false when the fixture is meant to fail it or nobody relies on it. */
  mustPass: boolean;
  doc?: () => FixtureDoc;
  /** A file the tree writer cannot make (deep-tree, password). */
  bytes?: () => Buffer;
}

/** The structure depth of deep-tree.pdf (AC-21). */
export const DEEP_TREE_DEPTH = 100_000;
/** many-glyphs.pdf: show-text operators of one glyph per page (AC-18; D-36 measures the output cap with it). */
export const MANY_GLYPHS_PER_PAGE = 18_000;
/** memory-bomb.pdf: all-black images on its one page, each this size (AC-20). */
export const MEMORY_BOMB = { images: 40, width: 2000, height: 2000 };

/** many-glyphs with `perPage` one-glyph operators on each of `pages` pages. */
export function manyGlyphsDoc(pages: number, perPage: number): FixtureDoc {
  return doc('Many glyphs', [H(1, 'Many glyphs'), ...Array.from({ length: pages }, (_, i): SNode => ({ role: 'P', newPage: i > 0, kids: [{ text: 'A', repeat: perPage }] }))], { layout: { size: 1 } });
}

export const FIXTURES: Fixture[] = [
  {
    name: 'basic',
    mustPass: true,
    doc: () =>
      doc('Quarterly sales', [
        H(1, 'Quarterly sales'),
        P('Sales by region for the third quarter.'),
        table(['Region', 'Sales'], [['North', '120'], ['South', '95']]),
        figure('Chart of sales', 1),
      ]),
  },
  {
    name: 'roles',
    // A figure without alt text fails PDF/UA-1 (7.3); the fixture is about roles, not compliance.
    mustPass: false,
    doc: () =>
      doc('Roles', [
        H(1, 'Roles in a tagged PDF'),
        P('This file has one of each structure the transcript names.'),
        H(2, 'Lists and links'),
        list(['First item', 'Second item', 'Third item']),
        { role: 'P', kids: [t('Read more on'), { role: 'Link', kids: [{ link: { text: 'the project page', uri: 'https://example.org/project' } }] }] },
        H(3, 'A table'),
        table(['Name', 'Value'], [['Alpha', '1'], ['Beta', '2']]),
        H(2, 'Figures'),
        figure('A bar chart of the two values', 2),
        figure(undefined, 3),
        P('End of the document.'),
      ]),
  },
  {
    name: 'five-pages',
    mustPass: true,
    doc: () =>
      doc('Five pages', [
        H(1, 'Five pages'),
        ...[1, 2, 3, 4, 5].flatMap((n): SNode[] => [
          H(2, `Section ${n}`, n > 1),
          P(`Section ${n} opens with a short paragraph that a listener hears first.`),
          P(`A second paragraph of section ${n} carries more words so that the page holds ordinary prose.`),
          list([`Point ${n}.1`, `Point ${n}.2`, `Point ${n}.3`]),
          table(['Item', 'Count'], [[`Item ${n}a`, String(n * 3)], [`Item ${n}b`, String(n * 5)]]),
          figure(`Figure for section ${n}`, 10 + n),
        ]),
      ]),
  },
  {
    name: 'stress',
    mustPass: true,
    doc: () =>
      doc('Stress', [
        H(1, 'Stress: sixty pages of tables and figures'),
        ...Array.from({ length: 60 }, (_, i): SNode[] => [
          H(2, `Page ${i + 1}`, i > 0),
          P(`Page ${i + 1} holds a table of four rows and a figure.`),
          table(['Quarter', 'North', 'South', 'West'], [1, 2, 3, 4].map((q) => [`Q${q}`, String((i * 7 + q * 3) % 100), String((i * 5 + q * 11) % 100), String((i * 3 + q * 13) % 100)])),
          figure(`Figure ${i + 1}: noise standing in for a photograph`, 100 + i, STRESS_IMAGE.width, STRESS_IMAGE.height, 240),
        ]).flat(),
      ]),
  },
  {
    name: 'big-tree',
    mustPass: false,
    doc: () => bigTreeDoc(BIG_TREE_PARAGRAPHS),
  },
  {
    name: 'rtl-reversed',
    // The fulgur case: veraPDF passes it (SPEC AC-53), though a reader may hear the line backwards.
    mustPass: true,
    doc: () =>
      doc('Right to left, stored reversed', [
        H(1, 'A Hebrew greeting'),
        P('The next line is Hebrew, stored in visual order with no ActualText.'),
        { role: 'P', lang: 'he', kids: [{ text: HEBREW_LINE, visual: true }] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'good-rtl',
    mustPass: true,
    doc: () =>
      doc('Right to left, with ActualText', [
        H(1, 'A Hebrew greeting'),
        // Shortened in milestone 4 (DECISIONS.md D-87): the first wording ran past the page's right edge, and its last words were never heard.
        P('Hebrew in visual order, with ActualText in logical order on its paragraph.'),
        { role: 'P', lang: 'he', actualText: HEBREW_LINE, kids: [{ text: HEBREW_LINE, visual: true }] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'control-rowspan',
    mustPass: true,
    doc: () => controlRowspan(),
  },
  // ---- Milestone 2 (the capture mount) ----
  {
    name: 'selftest',
    mustPass: true,
    doc: () => doc('Heard-As self-test', [H(1, 'Heard-As self-test'), P('This page is the capture mount self-test.')]),
  },
  {
    name: 'seventy-five-pages',
    mustPass: true,
    doc: () => doc('Seventy-five pages', [H(1, 'Seventy-five pages'), ...Array.from({ length: 75 }, (_, i): SNode[] => [H(2, `Page ${i + 1}`, i > 0), P(`Page ${i + 1} of 75.`)]).flat()]),
  },
  {
    name: 'no-tags',
    mustPass: false,
    doc: () => ({ ...doc('No tags', [H(1, 'A file with no tags'), P('Nothing in this file is tagged.')]), untagged: true }),
  },
  {
    name: 'password',
    mustPass: false,
    bytes: () => passwordPdf(),
  },
  {
    name: 'hostile',
    mustPass: false,
    doc: () => ({
      ...doc('Hostile', [
        H(1, 'A file that tries to reach out'),
        P('It opens a web address, runs a script and carries a font program.'),
        { role: 'P', kids: [t('See'), { role: 'Link', kids: [{ link: { text: 'an outside page', uri: 'https://hac-outside.invalid/link' } }] }] },
      ]),
      extra: (alloc, set) => {
        const js = alloc();
        const uri = alloc();
        const font = alloc();
        const desc = alloc();
        const program = alloc();
        // The script asks for the marker address; it runs only if scripting is on (AC-15).
        set(js, `<< /S /JavaScript /JS (app.launchURL\\("https://hac-marker.invalid/marker", true\\); this.getURL\\("https://hac-marker.invalid/marker2"\\);) >>`);
        set(uri, '<< /S /URI /URI (https://hac-outside.invalid/open-action) >>');
        const junk = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 37 + 11) & 255));
        set(program, Buffer.concat([Buffer.from(`<< /Length ${junk.length} /Length1 ${junk.length} >>\nstream\n`, 'latin1'), junk, Buffer.from('\nendstream', 'latin1')]));
        set(desc, `<< /Type /FontDescriptor /FontName /HacJunk /Flags 32 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 ${program} 0 R >>`);
        set(font, `<< /Type /Font /Subtype /TrueType /BaseFont /HacJunk /FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(500).join(' ')}] /FontDescriptor ${desc} 0 R /Encoding /WinAnsiEncoding >>`);
        return {
          catalog: `/OpenAction ${uri} 0 R /Names << /JavaScript << /Names [(hac) ${js} 0 R] >> >>`,
          pageResources: `/F2 ${font} 0 R`,
          pageOps: '/Artifact BMC BT /F2 9 Tf 54 40 Td (drawn with an embedded font program) Tj ET EMC',
        };
      },
    }),
  },
  {
    name: 'memory-bomb',
    mustPass: false,
    doc: () =>
      doc(
        'Memory bomb',
        [H(1, 'Images that are small in the file and large when decoded'), ...Array.from({ length: MEMORY_BOMB.images }, (_, i): SNode => ({ role: 'Figure', alt: `Black image ${i + 1}`, kids: [{ image: { width: MEMORY_BOMB.width, height: MEMORY_BOMB.height, seed: i, drawWidth: 8, zeros: true } }] }))],
        { layout: { size: 4, lead: 1.2, columns: 8 } },
      ),
  },
  {
    name: 'deep-tree',
    mustPass: false,
    bytes: () => deepTreePdf(DEEP_TREE_DEPTH),
  },
  {
    name: 'many-glyphs',
    mustPass: false,
    doc: () => manyGlyphsDoc(60, MANY_GLYPHS_PER_PAGE),
  },
  // ---- Milestone 3 (the transcript and the recorded examples) ----
  // Each declares its language on the Document element as well as in the catalog: payloadVersion 1 carries
  // the structure tree's Lang, not the catalog's (DECISIONS.md D-63; HANDOFF.md, Spec issues, SI-6).
  {
    name: 'table-3x2',
    mustPass: true,
    doc: () => docEn('A table of three rows', [H(1, 'Opening hours'), table(['Day', 'Hours'], [['Monday', '9 to 5'], ['Saturday', '10 to 2']])]),
  },
  {
    name: 'lang-span',
    // The Arabic word is stored in visual order with ActualText in logical order on its Span, as good-rtl.pdf does for Hebrew.
    mustPass: true,
    doc: () =>
      docEn('A word in Arabic', [
        H(1, 'A word in Arabic'),
        { role: 'P', kids: [t('The Arabic word'), { role: 'Span', lang: 'ar', actualText: ARABIC_WORD, kids: [{ text: ARABIC_WORD, visual: true }] }, t('means peace.')] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'multi-page',
    mustPass: true,
    doc: () =>
      docEn('Three pages', [
        H(1, 'Three pages'),
        ...[1, 2, 3].flatMap((n): SNode[] => [H(2, `Part ${n}`, n > 1), P(`Part ${n} has one paragraph and a list.`), list([`Step ${n}.1`, `Step ${n}.2`])]),
      ]),
  },
  {
    name: 'good-table',
    mustPass: true,
    doc: () =>
      docEn('Moons of the inner planets', [
        H(1, 'Moons of the inner planets'),
        P('How many moons each inner planet has.'),
        table(['Planet', 'Moons'], [['Mercury', '0'], ['Venus', '0'], ['Earth', '1'], ['Mars', '2']]),
        P('Only Earth and Mars have moons.'),
      ]),
  },
  {
    name: 'no-alt',
    // A Figure with neither Alt nor ActualText fails PDF/UA-1 (7.3); that is the fault it shows.
    mustPass: false,
    doc: () => docEn('A chart without a description', [H(1, 'Visitors by month'), P('The chart below shows visitors by month.'), figure(undefined, 31), P('End of the document.')]),
  },
  // ---- Milestone 4 (the intended reading and the eight fault classes) ----
  // The five known-good files of AC-47 (good-table and good-rtl are earlier), then one file per fault class.
  {
    name: 'good-lists',
    mustPass: true,
    doc: () =>
      docEn(
        'A packing list',
        [
          H(1, 'A packing list'),
          P('Two lists, the second with a list inside one of its items.'),
          list(['Passport', 'Tickets', 'Charger']),
          H(2, 'Clothes'),
          {
            role: 'L',
            kids: [
              { role: 'LI', kids: [{ role: 'Lbl', kids: [t('•')] }, { role: 'LBody', kids: [t('Shirts')] }] },
              { role: 'LI', kids: [{ role: 'Lbl', kids: [t('•')] }, { role: 'LBody', kids: [t('Shoes'), list(['Boots', 'Sandals'])] }] },
            ],
          },
          P('End of the document.'),
        ],
        footerArtifact('Page 1 of 1'),
      ),
  },
  {
    name: 'good-figures',
    // S3-5: the link's appearance stream draws text that is not the page's own content and must give no fault (AC-41).
    mustPass: true,
    doc: () =>
      docEn('Two figures and a link', [
        H(1, 'Two figures and a link'),
        P('Each figure has a description.'),
        figure('A map of the old town with the market square marked', 41),
        figure('A photograph of the town hall clock', 42),
        { role: 'P', kids: [t('The guide is on'), { role: 'Link', kids: [{ link: { text: 'the town website', uri: 'https://example.org/guide', appearance: 'Drawn by the link appearance' } }] }] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'good-multilang',
    mustPass: true,
    doc: () =>
      docEn('Greetings in four languages', [
        H(1, 'Greetings in four languages'),
        P('The same greeting in English, French, Hebrew and Arabic.'),
        { role: 'P', lang: 'fr', kids: [t('Bonjour tout le monde.')] },
        { role: 'P', lang: 'he', actualText: HEBREW_LINE, kids: [{ text: HEBREW_LINE, visual: true }] },
        { role: 'P', kids: [t('In Arabic,'), { role: 'Span', lang: 'ar', actualText: ARABIC_WORD, kids: [{ text: ARABIC_WORD, visual: true }] }, t('means peace.')] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'order-swap',
    // AC-39: the structure tree says first, then second; the content stream draws the second paragraph first.
    mustPass: true,
    doc: () =>
      docEn('Two steps', [H(1, 'Two steps'), P('First, open the box.'), P('Then, take out the kettle.'), P('End of the document.')], {
        reorder: (ops) => [ops[0], ops[2], ops[1], ...ops.slice(3)],
      }),
  },
  {
    name: 'untagged-text',
    // AC-41: one cell's text is drawn outside any structure element and is not an artifact; PDF/UA-1 (7.1) rejects it.
    mustPass: false,
    doc: () =>
      docEn('A table with one untagged cell', [
        H(1, 'Opening hours'),
        { role: 'Table', kids: [TR(TH('Day'), TH('Hours')), TR(TD('Monday'), TDuntagged('9 to 5')), TR(TD('Saturday'), TD('10 to 2'))] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'two-figures-no-alt',
    // AC-48: no-alt.pdf with a second figure without a description under the same heading.
    mustPass: false,
    doc: () =>
      docEn('Two charts without a description', [H(1, 'Visitors by month'), P('The charts below show visitors by month.'), figure(undefined, 31), figure(undefined, 32), P('End of the document.')]),
  },
  {
    name: 'lang-missing',
    // AC-44: lang-span.pdf without the Span's Lang: Arabic text where English is in force.
    mustPass: true,
    doc: () =>
      docEn('A word in Arabic, no language', [
        H(1, 'A word in Arabic'),
        { role: 'P', kids: [t('The Arabic word'), { role: 'Span', actualText: ARABIC_WORD, kids: [{ text: ARABIC_WORD, visual: true }] }, t('means peace.')] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'table-shape',
    // AC-45: a 3-row table with no header cells, every cell an ordinary data cell.
    mustPass: false,
    doc: () =>
      docEn('A table without headers', [
        H(1, 'Opening hours'),
        { role: 'Table', kids: [TR(TD('Day'), TD('Hours')), TR(TD('Monday'), TD('9 to 5')), TR(TD('Saturday'), TD('10 to 2'))] },
        P('End of the document.'),
      ]),
  },
  {
    name: 'repeated-title',
    // AC-46: an H1 whose /Alt repeats its own text.
    mustPass: true,
    doc: () =>
      docEn('A title said twice', [{ role: 'H1', alt: 'Annual report 2026', kids: [t('Annual report 2026')] }, P('The report covers the whole year.'), P('End of the document.')]),
  },
  // ---- Milestone 4's review fixes (AC-40, D-99): a running header drawn as an artifact, first in the content
  // stream, that repeats the heading, as /Artifact BDC (its tag reaches the page) and /Artifact BMC (lost, SI-7).
  // From the Manager's acceptance probes (acceptance/m4/probes/generate-probe.diff).
  ...(['BDC', 'BMC'] as const).map((kind) => ({
    name: `header-${kind.toLowerCase()}`,
    mustPass: true,
    doc: () =>
      docEn('A packing list', [H(1, 'A packing list'), P('Two lists, the second with a list inside one of its items.'), list(['Passport', 'Tickets']), P('End of the document.')], {
        extra: () => ({ pageOps: `${kind === 'BDC' ? '/Artifact <</Type /Pagination /Subtype /Header>> BDC' : '/Artifact BMC'} BT /F1 9 Tf 54 770 Td (A packing list) Tj ET EMC` }),
        reorder: (ops: string[]) => [ops[ops.length - 1], ...ops.slice(0, -1)],
      }),
  })),
  // ---- Milestone 4's round-2 fixes (R4.2-1, D-112): headings pdf.js gives no valid aria-level.
  {
    // Unnumbered H headings, each first in its Sect (PDF/UA-1 allows H, but not mixed with H<n>).
    name: 'heading-h',
    mustPass: true,
    doc: () =>
      docEn('Unnumbered headings', [
        { role: 'Sect', kids: [{ role: 'H', kids: [t('Opening times')] }, P('The shop opens at nine.')] },
        { role: 'Sect', kids: [{ role: 'H', kids: [t('Prices')] }, P('Every item costs one coin.')] },
      ]),
  },
  {
    // Numbered headings from H1 to H11, none skipped: H10 and H11 are past the levels Chromium accepts. Not PDF/UA:
    // H7 and deeper are not standard types and have no role map (7.1-5), as files with deep headings often have.
    name: 'heading-deep',
    mustPass: false,
    doc: () => docEn('Deep headings', [...Array.from({ length: 11 }, (_, k) => H(k + 1, `Level ${k + 1}`)), P('End of the document.')]),
  },
  // ---- Milestone 5: the controls that generate quirks.json (AC-55, section 4), beside control-rowspan, basic and roles.
  // Each is a correct file: a reading difference found on it is the viewer's, not the file's.
  {
    // An abbreviation whose Span carries ActualText: a viewer that applies it is heard "Doctor", one that does not, "Dr.".
    name: 'control-actualtext',
    mustPass: true,
    doc: () =>
      docEn('ActualText control', [
        H(1, 'An abbreviation with ActualText'),
        { role: 'P', kids: [t('Please ask'), { role: 'Span', actualText: 'Doctor', kids: [t('Dr.')] }, t('Smith for the results.')] },
        P('End of the document.'),
      ]),
  },
  {
    // Two columns, drawn and tagged in the same order (the first column, then the second): a viewer that reads the page
    // by position rather than by the file's order would interleave them.
    name: 'control-order',
    mustPass: true,
    doc: () =>
      docEn(
        'Reading order control',
        [
          H(1, 'Two columns'),
          P('The left column opens the text.'),
          P('It continues down the left side.'),
          P('The right column comes second.'),
          P('It ends the text on the right.'),
        ],
        { layout: { columns: 2 } },
      ),
  },
];

function controlRowspan(): FixtureDoc {
  return doc('RowSpan control', [
    H(1, 'A table with a cell spanning two rows'),
    {
      role: 'Table',
      kids: [TR(TH('Item'), TH('Detail')), TR(TD('Shared', { RowSpan: 2 }), TD('first')), TR(TD('second'))],
    },
  ]);
}


export interface Made {
  name: string;
  file: string;
  bytes: number;
  sha256: string;
  pages: number;
}

/** Writes every fixture into `outDir` and returns what it wrote. */
export function generateAll(outDir: string, only?: string[]): Made[] {
  fs.mkdirSync(outDir, { recursive: true });
  const made: Made[] = [];
  for (const f of FIXTURES) {
    if (only && !only.includes(f.name)) continue;
    const bytes = f.bytes ? f.bytes() : writePdf((f.doc as () => FixtureDoc)());
    const file = path.join(outDir, `${f.name}.pdf`);
    fs.writeFileSync(file, bytes);
    const pages = Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(bytes.toString('latin1'))?.[1] ?? 0);
    made.push({ name: f.name, file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), pages });
  }
  return made;
}

export const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const only = process.argv.slice(2);
  for (const m of generateAll(OUT_DIR, only.length ? only : undefined)) console.log(`${m.name}\t${m.pages} pages\t${m.bytes} bytes\t${m.sha256}`);
}
