/** The referee's Web Worker (SPEC AC-35): one program in, its verdict out (see judge.ts). */
import { answer } from './judge';

self.onmessage = (e: MessageEvent<unknown>) => self.postMessage(answer(e.data));
