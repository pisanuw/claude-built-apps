/**
 * The hub's process handler (process.ts) on the real process, run as its own
 * process by process.test.ts: a promise rejects with nobody to handle it, then
 * the process says it is still up and exits 0. Without the handler Node ends
 * it with exit 1 before the timer runs.
 */
import { keepServingOnRejection } from '../../src/process.js';

keepServingOnRejection();
void Promise.reject(new TypeError('visitor-secret-in-the-message'));
setTimeout(() => {
  console.log('still up');
}, 0);
