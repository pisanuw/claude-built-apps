// Part 2 of the job's own reading (Heard-As Check AC-12): each show-text
// string of a page's operator list, in content-stream order, with its glyphs'
// Unicode in storage order, its marked-content id, the tag of the marked
// content that gives that id, and the Artifact and ReversedChars tags of every
// marked-content sequence around it. Pure (no pdf.js, no page), so the unit
// tests run it in Node; capture.mjs counts and keeps what it emits.

/** The tags that `tags` keeps (AC-12 part 2). */
export const KEPT_TAGS = Object.freeze(['Artifact', 'ReversedChars']);

/**
 * A marked-content tag by its name (SI-7, D-95). pdf.js 6.5.438's
 * getOperatorList passes a BDC tag as a string (it rewrites BDC's arguments to
 * [name, MCID]) and a BMC tag as its Name object, which reaches the page as
 * { name }. Anything else is no tag.
 */
export function tagName(t) {
  if (typeof t === 'string') return t;
  if (t && typeof t === 'object' && typeof t.name === 'string') return t.name;
  return null;
}

/**
 * A BMC tag: only its Name object (R2.F2-1). A string operand, as in the
 * malformed `(Artifact) BMC`, is no tag for pdf.js either, which then reads
 * the text aloud; taking it as one would hide that text from the reading.
 */
export function bmcTag(t) {
  return t && typeof t === 'object' && typeof t.name === 'string' ? t.name : null;
}

/**
 * Emits one run for each show-text operator of `ops` (pdf.js's operator list:
 * fnArray and argsArray), page `p`, with `O` pdf.js's OPS. A run is
 * { p, mcid, tag, tags, text }: `mcid` and `tag` from the innermost marked
 * content with an integer MCID (null when none), `tags` the kept tags of every
 * enclosing sequence, outermost first.
 */
export function readRuns(ops, O, p, emit) {
  const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const a = ops.argsArray[i] || [];
    if (fn === O.beginMarkedContentProps) stack.push({ tag: tagName(a[0]), mcid: Number.isInteger(a[1]) ? a[1] : null });
    else if (fn === O.beginMarkedContent) stack.push({ tag: bmcTag(a[0]), mcid: null });
    else if (fn === O.endMarkedContent) stack.pop();
    else if (fn === O.showText || fn === O.showSpacedText || fn === O.nextLineShowText || fn === O.nextLineSetSpacingShowText) {
      const glyphs = (fn === O.nextLineSetSpacingShowText ? a[2] : a[0]) || [];
      const text = glyphs.map((g) => (typeof g === 'object' && g ? (g.unicode ?? '') : '')).join('');
      const mc = [...stack].reverse().find((x) => x.mcid !== null) ?? null;
      const tags = stack.map((x) => x.tag).filter((t) => KEPT_TAGS.includes(t));
      emit({ p, mcid: mc ? mc.mcid : null, tag: mc ? mc.tag : null, tags, text });
    }
  }
}
