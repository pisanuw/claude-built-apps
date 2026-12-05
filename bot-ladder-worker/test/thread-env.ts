/** A thread entry for the runner's tests (R3b.1-3): it answers with its environment's keys and its heap limits. */
import { parentPort, resourceLimits } from 'node:worker_threads';

parentPort!.postMessage({ ok: true, out: { env: Object.keys(process.env), limits: resourceLimits } });
