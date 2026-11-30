/**
 * The Differences tab (AC-49): the faults by page in two labelled groups,
 * "File faults" and "Reading differences", each with its class in plain
 * words, its severity, page, the heard text, the intended text and one
 * sentence on why it matters (src/core/data/fault-classes.json). Below them,
 * "Viewer quirks (not counted against your file)" lists each quirk entry that
 * applies once, with its number and first page, and the reading differences
 * it covers (AC-55). Everything is text; nothing is said by colour alone.
 */
import { FAULT_CLASSES, NO_TAGS_TO_COMPARE, type Fault } from '../core/faults';
import { quirkCount, QUIRKS_HEADING } from '../core/quirks';
import type { ResultObject } from '../core/report';
import { NO_DIFFERENCES } from '../core/text';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** What a fault's "Heard" line says when nothing is heard there. */
export const NOTHING_HEARD = 'Nothing is heard here.';
/** What a fault's "Intended" line says when the intended reading has nothing there. */
export const NOT_INTENDED = 'Not in the intended reading.';

function faultItem(doc: Document, f: Fault): HTMLLIElement {
  const c = FAULT_CLASSES[f.class];
  const li = el(doc, 'li', { class: `fault severity-${f.severity}`, 'data-class': f.class });
  const head = el(doc, 'p', { class: 'fault-head' });
  head.append(el(doc, 'strong', {}, c.title), doc.createTextNode(` (${f.quirk ? 'viewer quirk, not counted' : f.severity === 'error' ? 'error' : 'warning'}), page ${f.page}`));
  li.append(head);
  const dl = el(doc, 'dl', { class: 'fault-detail' });
  const row = (term: string, value: string) => dl.append(el(doc, 'dt', {}, term), el(doc, 'dd', {}, value));
  if (f.class === 'reading-order' && f.blocks?.length === 2) {
    const [a, b] = f.blocks;
    row('Heard', `“${a.words}” (page ${a.page}), then “${b.words}” (page ${b.page})`);
    row('Intended', `“${b.words}” (page ${b.page}), then “${a.words}” (page ${a.page})`);
  } else {
    if (f.drawn) row('Drawn', f.drawn);
    row('Heard', f.heard || NOTHING_HEARD);
    row('Intended', f.intended || NOT_INTENDED);
  }
  if (!f.quirk) row('Why it matters', c.why);
  li.append(dl);
  return li;
}

/** The panel's content for a result. */
export function differencesPanel(doc: Document, result: ResultObject): DocumentFragment {
  const frag = doc.createDocumentFragment();
  if (result.faults === null) {
    frag.append(el(doc, 'p', { class: 'notice' }, NO_TAGS_TO_COMPARE));
    return frag;
  }
  const faults = result.faults.filter((f) => !f.quirk);
  if (!faults.length) frag.append(el(doc, 'p', { class: 'notice' }, NO_DIFFERENCES));
  else frag.append(...faultGroups(doc, faults));
  if (result.quirks.length) frag.append(quirksSection(doc, result));
  return frag;
}

/** "Viewer quirks (not counted against your file)" (AC-55): each entry once, then the differences it covers. */
function quirksSection(doc: Document, result: ResultObject): HTMLElement {
  const section = el(doc, 'section', { class: 'fault-group quirks', 'aria-labelledby': 'group-quirks' });
  section.append(
    el(doc, 'h3', { id: 'group-quirks' }, `${QUIRKS_HEADING} (${result.quirks.length})`),
    el(doc, 'p', { class: 'muted' }, 'How this viewer pair reads files like this one. They are left out of the counts, the verdict and the CI rule.'),
  );
  const ul = el(doc, 'ul', { class: 'faults' });
  for (const q of result.quirks) {
    const li = el(doc, 'li', { class: 'fault quirk', 'data-quirk': q.id });
    const head = el(doc, 'p', { class: 'fault-head' });
    head.append(el(doc, 'strong', {}, q.title), doc.createTextNode(`: ${quirkCount(q)}`));
    li.append(head, el(doc, 'p', {}, q.pattern));
    const covered = (result.faults ?? []).filter((f) => f.quirk && f.quirkId === q.id);
    if (covered.length) {
      const inner = el(doc, 'ul', { class: 'faults' });
      for (const f of covered) inner.append(faultItem(doc, f));
      li.append(inner);
    }
    ul.append(li);
  }
  section.append(ul);
  return section;
}

function faultGroups(doc: Document, faults: Fault[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  const groups = [
    ['File faults', 'file', 'Found in the file itself, whatever the viewer does.'],
    ['Reading differences', 'reading', 'Places where what is heard differs from the intended reading.'],
  ] as const;
  for (const [title, kind, about] of groups) {
    const list = faults.filter((f) => f.kind === kind);
    const id = `group-${kind}`;
    const section = el(doc, 'section', { class: 'fault-group', 'aria-labelledby': id });
    section.append(el(doc, 'h3', { id }, `${title} (${list.length})`), el(doc, 'p', { class: 'muted' }, about));
    if (!list.length) section.append(el(doc, 'p', {}, 'None found.'));
    else {
      const ul = el(doc, 'ul', { class: 'faults' });
      for (const f of [...list].sort((a, b) => a.page - b.page)) ul.append(faultItem(doc, f));
      section.append(ul);
    }
    out.push(section);
  }
  return out;
}
