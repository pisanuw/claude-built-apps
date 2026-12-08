import type { Express } from 'express';
import { createApp } from './app.js';
import { loadConfig, type Config } from './config.js';
import { FileActivityStore } from './store.js';
import { NoopEmailer, ResendEmailer, startDigests, type Emailer } from './email.js';

export interface Service {
  app: Express;
  config: Config;
  emailer: Emailer;
  /**
   * Arm the background idle sweep (unref'd, once per minute), the one place
   * that sends the idle digest (at most one every 15 minutes, counting the
   * start as one: email.ts, startDigests).
   * Separate from construction so tests and embedders opt in explicitly; the
   * standalone entry and the backend hub both call it when email is enabled.
   */
  startSweep: () => void;
}

/**
 * Wire the full mult-streak service (config, store, emailer, app) without
 * binding a port. The standalone entry (index.ts) listens on it directly;
 * backend-hub mounts `service.app` under a path prefix instead.
 */
export function createService(env: NodeJS.ProcessEnv = process.env): Service {
  const config = loadConfig(env);
  const store = new FileActivityStore(config.activityFile);

  let emailer: Emailer;
  if (config.resendApiKey && config.adminEmail) {
    emailer = new ResendEmailer({
      apiKey: config.resendApiKey,
      from: config.fromEmail,
      to: config.adminEmail,
    });
  } else {
    emailer = new NoopEmailer();
  }

  const idleMs = config.idleMinutes * 60 * 1000;
  const app = createApp({ store, emailer, cookieSecret: config.cookieSecret });

  const startSweep = (): void => {
    startDigests(store, emailer, idleMs, (m) => console.warn('[sweep]', m));
  };

  return { app, config, emailer, startSweep };
}
