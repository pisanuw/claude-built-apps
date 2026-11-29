/**
 * The pinned viewer pair (AC-2): pdf.js as pinned in heard-as-check-worker's
 * package.json and Chromium as pinned in backend-hub's Dockerfile.
 * test/samples.test.ts checks these against both files when the repository
 * holds them, and every recorded sample against these (AC-28).
 */
export const PINNED_VIEWER = { pdfjs: '6.5.438', chromium: '158.0.8127.36' } as const;

/** "pdf.js <version> in Chromium <version>" (AC-13, AC-33). */
export function viewerLabel(v: { pdfjs: string; chromium: string }): string {
  return `pdf.js ${v.pdfjs} in Chromium ${v.chromium}`;
}
