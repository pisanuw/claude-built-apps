/**
 * The match worker: plays one practice match off the page's thread, so the
 * page stays responsive (AC-11, AC-12). The page starts a new worker for each
 * run and ends it to cancel.
 */
import type { RunAnswer, RunRequest } from './protocol.ts';
import { quickjsForBrowser } from './quickjs-browser.ts';
import { runRequest } from './run-match.ts';

const scope = self as unknown as { onmessage: ((e: MessageEvent<RunRequest>) => void) | null; postMessage: (a: RunAnswer) => void };
const factory = quickjsForBrowser();

scope.onmessage = (e) => {
  if (e.data?.type !== 'run') return;
  void runRequest(factory, e.data, (a) => scope.postMessage(a)).then((r) => scope.postMessage(r));
};
