/** The hint search's Web Worker (AC-32): answers each request with the hint for its line (src/ui/hints.ts). */
import { answer, type HintRequest } from './hints';

self.addEventListener('message', (e: MessageEvent) => {
  const request = e.data as HintRequest & { id: number };
  self.postMessage({ id: request.id, hint: answer(request) });
});
