// Netlify Function serving the mult-streak API. The static game page is served
// by Netlify's CDN (publish dir dist/public); only /api/* runs here. It wraps
// the same Express app the standalone server uses, via serverless-http.
//
// Note: a Netlify function has no persistent disk across invocations and no
// background process, and a request never sends email, so the idle digest is
// not sent from here. The game and the 24h lockout work fully (their state
// lives in the signed cookie); the digest comes from the Render deployment. See README.
import serverless from 'serverless-http';
import { createApp } from '../../dist/app.js';
import { FileActivityStore } from '../../dist/store.js';
import { NoopEmailer, ResendEmailer } from '../../dist/email.js';
import { loadConfig } from '../../dist/config.js';

const config = loadConfig();
const store = new FileActivityStore(config.activityFile);
const emailer =
  config.resendApiKey && config.adminEmail
    ? new ResendEmailer({ apiKey: config.resendApiKey, from: config.fromEmail, to: config.adminEmail })
    : new NoopEmailer();

// The emailer is read only for the health route's `email` flag.
const app = createApp({
  store,
  emailer,
  cookieSecret: config.cookieSecret,
});
const inner = serverless(app);

export const handler = async (event, context) => {
  if (typeof event.path === 'string') {
    event.path = event.path.replace(/^\/\.netlify\/functions\/api/, '/api');
    if (!event.path.startsWith('/api')) {
      event.path = `/api${event.path.startsWith('/') ? '' : '/'}${event.path}`;
    }
  }
  return inner(event, context);
};
