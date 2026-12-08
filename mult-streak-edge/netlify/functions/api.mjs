// Netlify Function serving the mult-streak API. The static game page is served
// by Netlify's CDN (publish dir dist/public); only /api/* runs here. It wraps
// the same Express app the standalone server uses, via serverless-http.
//
// The game and the 24h lockout live in the signed cookie. For the idle digest,
// an answer is recorded in the Netlify Blobs store (one small key, src/blobs.ts)
// and this handler waits for that write, at most half a second, before it
// answers; when the store fails, this instance stops writing for a minute (one
// log line). Nothing else here touches the store, and a request never sends
// email. The digest is sent by the scheduled function digest.mjs. With email
// off (no RESEND_API or ADMIN_EMAIL) nothing is recorded. See README.
import serverless from 'serverless-http';
import { connectLambda, getStore } from '@netlify/blobs';
import { createApp } from '../../dist/app.js';
import { BlobsActivityStore, STORE_NAME } from '../../dist/blobs.js';
import { boundedFetch, WRITE_MS } from '../../dist/netlify.js';
import { loadConfig } from '../../dist/config.js';

const config = loadConfig();
const emailOn = Boolean(config.resendApiKey && config.adminEmail);
// The write ends within WRITE_MS, with no retry: shorter than the handler's wait for it (SETTLE_MS).
const storeFetch = boundedFetch(fetch, { timeoutMs: WRITE_MS });
const store = new BlobsActivityStore(emailOn ? () => getStore(STORE_NAME, { fetch: storeFetch }) : null, {
  log: (m) => console.warn('[activity]', m),
});

// The health route reads `enabled` only: whether the digest function can send.
const emailer = {
  enabled: emailOn,
  send: async () => {
    throw new Error('a request never sends: the digest function does');
  },
};

const app = createApp({ store, emailer, cookieSecret: config.cookieSecret });
const inner = serverless(app);

export const handler = async (event, context) => {
  if (typeof event.path === 'string') {
    event.path = event.path.replace(/^\/\.netlify\/functions\/api/, '/api');
    if (!event.path.startsWith('/api')) {
      event.path = `/api${event.path.startsWith('/') ? '' : '/'}${event.path}`;
    }
  }
  if (emailOn) {
    try {
      // This function runs in Lambda compatibility mode: the store's access comes with each event.
      connectLambda(event);
    } catch {
      // No store for this event: the write fails and logs one line; the game goes on.
    }
  }
  try {
    return await inner(event, context);
  } finally {
    await store.settle();
  }
};
