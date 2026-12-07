import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { FileActivityStore } from './store.js';
import { NoopEmailer, ResendEmailer, startDigests, type Emailer } from './email.js';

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

  // Background sweep: the one place that sends the idle digest when run as a
  // server (at most one every 15 minutes, counting the start as one: email.ts,
  // startDigests). On Netlify there is no such process: the scheduled function
  // netlify/functions/digest.mjs sends it instead (src/blobs.ts, README).
  startDigests(store, emailer, idleMs, (m) => console.warn('[sweep]', m));

  app.listen(config.port, () => {
    console.log(
      `mult-streak on :${config.port} (email: ${emailer.enabled ? 'on' : 'off'}, idle ${config.idleMinutes}m)`,
    );
  });
}

main();
