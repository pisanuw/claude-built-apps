import type { Issue, Rule } from '../types.js';
import { describeElement, snippetOf, accessibleName, isHiddenFromA11y } from '../dom.js';

const GENERIC = new Set([
  'click here',
  'here',
  'read more',
  'more',
  'link',
  'this',
  'learn more',
  'details',
]);

/**
 * WCAG 2.4.4 Link Purpose. Links must make sense out of context. Screen reader
 * users often pull up a list of all links; "click here" x12 tells them nothing.
 */
export const linkTextRule: Rule = {
  id: 'link-text',
  title: 'Unclear or empty link text',
  wcagCriterion: '2.4.4 Link Purpose (In Context)',
  wcagLevel: 'A',
  defaultSeverity: 'moderate',
  profiles: ['screen-reader'],

  evaluate(doc: Document): Issue[] {
    const issues: Issue[] = [];
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      if (isHiddenFromA11y(a)) continue;
      // The name includes the alt text of images inside the link, so a logo
      // link with <img alt="Home"> has a name; one whose image has empty or
      // missing alt does not.
      const name = accessibleName(a, doc).toLowerCase();

      if (!name) {
        const images = Array.from(a.querySelectorAll('img'));
        // An image with alt text that still gives no name is hidden from screen readers.
        const hiddenAlt = images.some((img) => img.getAttribute('alt')?.trim());
        issues.push(
          this.makeIssue(
            hiddenAlt
              ? 'This link has no text a screen reader can use: the image inside it has alt text, but the image is hidden from screen readers (aria-hidden, hidden, display:none or role="presentation"), so only its URL or "link" is announced.'
              : images.length
                ? 'This link has no text, and the image inside it has no alt text, so a screen reader announces only its URL or "link".'
                : 'This link has no text at all, so a screen reader announces only its URL or "link".',
            a,
            'critical',
            hiddenAlt
              ? 'Remove what hides the image from screen readers (aria-hidden="true", hidden, display:none or role="presentation"), or give the link text or an aria-label that names the destination.'
              : undefined,
          ),
        );
        continue;
      }
      if (GENERIC.has(name)) {
        issues.push(
          this.makeIssue(
            `Link text "${name}" is meaningless out of context; in a links list it gives no clue where it goes.`,
            a,
            'moderate',
          ),
        );
      }
    }
    return issues;
  },

  makeIssue(impact: string, el: Element, severity: Issue['severity'], fix?: string): Issue {
    return {
      ruleId: this.id,
      title: this.title,
      severity,
      wcagCriterion: this.wcagCriterion,
      wcagLevel: this.wcagLevel,
      profiles: this.profiles,
      impact,
      selector: describeElement(el),
      snippet: snippetOf(el),
      suggestedFix:
        fix ??
        'Write link text that describes the destination, e.g. "Download the syllabus (PDF)" instead of "click here". For an image link, give the image alt text that names the destination; for icon-only links add aria-label.',
    };
  },
} as Rule & { makeIssue(impact: string, el: Element, severity: Issue['severity'], fix?: string): Issue };
