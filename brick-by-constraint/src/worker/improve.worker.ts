/**
 * The Web Worker of "Improve the layout" (AC-49): the search runs here, so
 * the page stays responsive. Between runs of moves it pauses through a
 * message channel (no clamped timer), so a "cancel" from the page is read.
 */
import type { FromWorker, ToWorker } from './protocol';
import { createRunner } from './runner';

interface Scope {
  postMessage(m: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
}
const scope = self as unknown as Scope;

const channel = new MessageChannel();
let wake: (() => void) | null = null;
channel.port1.onmessage = () => {
  const w = wake;
  wake = null;
  w?.();
};
const pause = (): Promise<void> =>
  new Promise((resolve) => {
    wake = resolve;
    channel.port2.postMessage(0);
  });

const runner = createRunner((m) => scope.postMessage(m), pause);
scope.onmessage = (e) => {
  void runner.onMessage(e.data);
};
