/**
 * A hub whose checker and capture both reject, run as its own process by
 * guard.test.ts: the parent sees whether a mount's rejection ends the process.
 * It prints its port on the first line of stdout.
 */
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createHub } from '../../src/hub.js';
import type { Service } from 'mult-streak';

const multStreak = { app: express(), config: {}, emailer: { enabled: false }, startSweep: () => {} } as unknown as Service;
const reject = async (): Promise<void> => {
  throw new Error('a mount failed');
};
const { app } = createHub({ multStreak, checker: { handle: reject }, capture: { handle: reject } });
const server = app.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${(server.address() as AddressInfo).port}\n`);
});
