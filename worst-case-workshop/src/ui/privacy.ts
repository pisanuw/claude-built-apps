/**
 * SPEC section 5, "Personal data": the rows the About page shows word for word under "What is stored" (AC-16 the
 * milestone 1 rows; milestone 5 adds its rows). Each row's five sentences are, in order: kept until, deleted by, who
 * can see it, in the export, processors. HANDOFF.md lists the file or migration that bears out each sentence.
 */

export interface PrivacyRow {
  name: string;
  sentences: [keptUntil: string, deletedBy: string, whoSees: string, inExport: string, processors: string];
}

export const PRIVACY_M1: PrivacyRow[] = [
  {
    name: 'Your cards and best in this browser',
    sentences: [
      "They are kept in this browser until you clear this site's data.",
      "Clearing this site's data in your browser removes your cards, your best and your light or dark choice.",
      'Only people who use this browser can see them.',
      'They stay in this browser, so no download from HintWise holds them.',
      'Netlify serves the page and, like any web host, sees the address each request comes from; the cards on screen are not sent to it or to anyone.',
    ],
  },
  {
    name: 'Visit counts',
    sentences: [
      'They are kept with no set end date.',
      'They cannot be picked out and deleted for one person, because they hold no name, email or IP address and cannot be linked from one day to the next.',
      'Nobody sees them as yours: HintWise sees totals, counted without cookies.',
      'No download holds them, because they are not tied to you.',
      'Supabase stores the counts.',
    ],
  },
];
