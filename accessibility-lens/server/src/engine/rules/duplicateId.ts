import type { Issue, IssueLevel, Rule, Severity } from '../types.js';
import { cut, ID_MAX } from '../limits.js';

/**
 * Duplicate ids. Not mapped to 4.1.1 Parsing: WCAG 2.2 removed that
 * criterion as obsolete, and the current WCAG 2.1 text says it "should be
 * considered as always satisfied for any content using HTML or XML", with
 * "incorrect states or names due to a duplicate ID" to be "reported under
 * those criteria rather than as issues with 4.1.1"
 * (https://www.w3.org/TR/WCAG21/#parsing, https://www.w3.org/TR/WCAG22/).
 *
 * So the criterion depends on whether anything points at the id. A
 * reference (label[for], aria-labelledby, aria-describedby, ...) resolves to
 * the first element with that id only:
 * - referenced for a name or state (label for, aria-labelledby,
 *   aria-activedescendant): 4.1.2 Name, Role, Value;
 * - referenced for another relationship (aria-describedby, aria-controls,
 *   aria-owns, aria-details, aria-errormessage, aria-flowto, headers,
 *   list): 1.3.1 Info and Relationships;
 * - not referenced: a best practice, not a WCAG failure on its own.
 */
const NAME_REFS = ['for', 'aria-labelledby', 'aria-activedescendant'];
const RELATION_REFS = [
  'aria-describedby',
  'aria-controls',
  'aria-owns',
  'aria-details',
  'aria-errormessage',
  'aria-flowto',
  'headers',
  'list',
];

const SC_NAME = { criterion: '4.1.2 Name, Role, Value', level: 'A' as IssueLevel };
const SC_RELATION = { criterion: '1.3.1 Info and Relationships', level: 'A' as IssueLevel };
const BEST_PRACTICE = {
  criterion: 'Best practice (not a WCAG failure on its own)',
  level: 'best-practice' as IssueLevel,
};

export const duplicateIdRule: Rule = {
  id: 'duplicate-id',
  title: 'Duplicate id attribute',
  wcagCriterion: '4.1.2 or 1.3.1 when the id is referenced; otherwise a best practice',
  wcagLevel: 'A',
  defaultSeverity: 'moderate',
  profiles: ['screen-reader'],

  evaluate(doc: Document): Issue[] {
    const seen = new Map<string, number>();
    for (const el of Array.from(doc.querySelectorAll('[id]'))) {
      const id = el.getAttribute('id');
      if (!id) continue;
      seen.set(id, (seen.get(id) ?? 0) + 1);
    }

    const refs = collectReferences(doc);
    const fragments = fragmentTargets(doc);
    const issues: Issue[] = [];
    for (const [id, count] of seen) {
      if (count < 2) continue;
      const by = refs.get(id) ?? new Set<string>();
      const names = NAME_REFS.filter((a) => by.has(a));
      const relations = RELATION_REFS.filter((a) => by.has(a));
      const mapping = names.length ? SC_NAME : relations.length ? SC_RELATION : BEST_PRACTICE;
      const severity: Severity = mapping === BEST_PRACTICE ? 'minor' : this.defaultSeverity;
      const attrs = [...names, ...relations].map((a) => (a === 'for' ? 'label for' : a));
      // The finding quotes the id up to five times: a long one is cut.
      const shown = cut(id, ID_MAX);

      issues.push({
        ruleId: this.id,
        title: this.title,
        severity,
        wcagCriterion: mapping.criterion,
        wcagLevel: mapping.level,
        profiles: this.profiles,
        impact: attrs.length
          ? `The id "${shown}" appears ${count} times and is referenced by ${attrs.join(', ')}. A reference reaches only the first element with that id, so the others can lose their ${names.length ? 'name' : 'relationship'} or get the wrong one.`
          : fragments.has(id)
            ? `The id "${shown}" appears ${count} times. No label or ARIA reference points at it, so this is not a WCAG failure on its own, but the link to "#${shown}" on this page reaches only the first one.`
            : `The id "${shown}" appears ${count} times. Nothing on the page refers to it, so this is not a WCAG failure on its own, but a label, ARIA reference or "#${shown}" link added later would reach only the first one.`,
        selector: `[id="${shown}"]`,
        snippet: `id="${shown}" (×${count})`,
        suggestedFix: `Make every id unique. Rename the duplicate "${shown}" values, e.g. "${shown}-1", "${shown}-2".`,
      });
    }
    return issues;
  },
};

/** Map each referenced id to the attributes that reference it. */
function collectReferences(doc: Document): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const attrs = [...NAME_REFS, ...RELATION_REFS];
  const selector = attrs.map((a) => `[${a}]`).join(',');
  for (const el of Array.from(doc.querySelectorAll(selector))) {
    for (const attr of attrs) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      // `for` names a control only on <label>; `list` is a reference only on <input>.
      const tag = el.tagName.toLowerCase();
      if (attr === 'for' && tag !== 'label') continue;
      if (attr === 'list' && tag !== 'input') continue;
      for (const token of value.trim().split(/\s+/)) {
        if (!out.has(token)) out.set(token, new Set());
        out.get(token)!.add(attr);
      }
    }
  }
  return out;
}

/**
 * Ids that a link on the page points at with "#id". Only for the message: a
 * fragment link does not make a duplicate id a WCAG failure (D-6).
 */
function fragmentTargets(doc: Document): Set<string> {
  const out = new Set<string>();
  for (const el of Array.from(doc.querySelectorAll('a[href^="#"], area[href^="#"]'))) {
    const raw = (el.getAttribute('href') ?? '').slice(1);
    if (!raw) continue;
    try {
      out.add(decodeURIComponent(raw));
    } catch {
      out.add(raw);
    }
  }
  return out;
}
