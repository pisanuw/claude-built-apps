/**
 * The Differences tab (AC-49): the faults by page in two labelled groups,
 * "File faults" and "Reading differences", each with its class in plain
 * words, its severity, page, the heard text, the intended text and one
 * sentence on why it matters (src/core/data/fault-classes.json). Everything
 * is text; nothing is said by colour alone.
 */
import { FAULT_CLASSES, type Fault } from '../core/faults';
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
  head.append(el(doc, 'strong', {}, c.title), doc.createTextNode(` (${f.severity === 'error' ? 'error' : 'warning'}), page ${f.page}`));
  li.append(head);
  const dl = el(doc, 'dl', { class: 'fault-detail' });
  const row = (term: string, value: string) => dl.append(el(doc, 'dt', {}, term), el(doc, 'dd', {}, value));
  if (f.class === 'reading-order' && f.blocks?.length === 2) {
    const [a, b] = f.blocks;
    row('Heard', `“${a.words}” (page ${a.page}), then “${b.words}” (page ${b.page})`);
    row('Intended', `“${b.words}” (page ${b.page}), then “${a.words}” (page ${a.page})`);
  } else {
    row('Heard', f.heard || NOTHING_HEARD);
    row('Intended', f.intended || NOT_INTENDED);
  }
  row('Why it matters', c.why);
  li.append(dl);
  return li;
}

/** The panel's content for a result. */
export function differencesPanel(doc: Document, result: ResultObject, noTags: boolean): DocumentFragment {
  const frag = doc.createDocumentFragment();
  if (noTags) {
    frag.append(el(doc, 'p', { class: 'notice' }, 'This PDF has no tags, so there is no intended reading to compare with what is heard.'));
    return frag;
  }
  if (!result.faults.length) {
    frag.append(el(doc, 'p', { class: 'notice' }, NO_DIFFERENCES));
    return frag;
  }
  const groups = [
    ['File faults', 'file', 'Found in the file itself, whatever the viewer does.'],
    ['Reading differences', 'reading', 'Places where what is heard differs from the intended reading.'],
  ] as const;
  for (const [title, kind, about] of groups) {
    const list = result.faults.filter((f) => f.kind === kind);
    const id = `group-${kind}`;
    const section = el(doc, 'section', { class: 'fault-group', 'aria-labelledby': id });
    section.append(el(doc, 'h3', { id }, `${title} (${list.length})`), el(doc, 'p', { class: 'muted' }, about));
    if (!list.length) section.append(el(doc, 'p', {}, 'None found.'));
    else {
      const ul = el(doc, 'ul', { class: 'faults' });
      for (const f of [...list].sort((a, b) => a.page - b.page)) ul.append(faultItem(doc, f));
      section.append(ul);
    }
    frag.append(section);
  }
  return frag;
}
