import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { FileActivityStore } from './store.js';
import { NoopEmailer, ResendEmailer, sendDigest, type Emailer } from './email.js';

function main(): void {
  const config = loadConfig();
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

  // Background sweep: the one place that sends the idle digest (at most one
  // every 15 minutes, email.ts). The Netlify function has no such process, so
  // it sends none (README).
  if (emailer.enabled) {
    setInterval(() => {
      void sendDigest(store, emailer, idleMs, Date.now(), (m) => console.warn('[sweep]', m));
    }, 60_000).unref();
  }

  app.listen(config.port, () => {
    console.log(
      `mult-streak on :${config.port} (email: ${emailer.enabled ? 'on' : 'off'}, idle ${config.idleMinutes}m)`,
    );
  });
}

main();
