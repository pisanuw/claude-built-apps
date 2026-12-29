/** The referee's Web Worker (SPEC AC-35): it says it has started, then one program in, its verdict out (see judge.ts). */
import { answer } from './judge';

self.onmessage = (e: MessageEvent<unknown>) => self.postMessage(answer(e.data));
// A worker whose script loaded: from now on an error is the judging's, not a start that failed (D-83).
self.postMessage({ ready: true });
