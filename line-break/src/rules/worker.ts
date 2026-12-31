/**
 * The rule's Web Worker (AC-66): it parses the rule and runs it on each paragraph in turn, saying when each starts and
 * what it gave, so the page stays responsive and can end the worker (Stop, or the backstop of src/rules/runner.ts).
 * The run itself reads no clock (AC-61); the worker times each paragraph only to report it (`ms`), for the step
 * limit's measurement (build/DECISIONS.md, AC-64).
 */
import { compileRule, RuleSyntaxError } from './language';
import { runParagraph } from './run';
import type { RunRequest, WorkerMessage } from './protocol';

const post = (m: WorkerMessage) => (self as unknown as { postMessage(m: WorkerMessage): void }).postMessage(m);

// The script has loaded: the page starts the backstop's time from here, not from the fetch (R5.2-2).
post({ type: 'ready' });

self.addEventListener('message', (e: MessageEvent<RunRequest>) => {
  const msg = e.data;
  if (!msg || msg.type !== 'run') return;
  let rule;
  try {
    rule = compileRule(msg.source);
  } catch (err) {
    if (err instanceof RuleSyntaxError) post({ type: 'syntax', line: err.line, column: err.column, message: err.message });
    else post({ type: 'fault' });
    return;
  }
  for (let index = 0; index < msg.paragraphs.length; index++) {
    post({ type: 'start', index });
    const t0 = performance.now();
    try {
      const result = runParagraph(rule, msg.paragraphs[index], msg.limit);
      post({ type: 'done', index, result, ms: performance.now() - t0 });
    } catch {
      post({ type: 'done', index, result: { ok: false, kind: 'error', message: 'The run failed in this browser.', steps: 0, line: null }, ms: performance.now() - t0 });
    }
  }
  post({ type: 'end' });
});
