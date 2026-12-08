// Netlify Scheduled Function: mult-streak's idle digest, every 15 minutes
// (owner, 7 December 2026, question 4). It reads the players the API function
// recorded in the Netlify Blobs store and sends at most one digest per quarter
// hour, with the same rules and wording as the hub's sweep (src/netlify.ts,
// scheduledDigest; src/blobs.ts, runDigest, which calls src/email.ts's
// sendDigest). Netlify stops a scheduled run after 30 seconds: the run has
// deadlines inside that, and each request to the store or to Resend has a time
// limit. Without RESEND_API and ADMIN_EMAIL it does nothing. It runs only on
// the published deploy.
import { getStore } from '@netlify/blobs';
import { loadConfig } from '../../dist/config.js';
import { scheduledDigest } from '../../dist/netlify.js';

export default async () => {
  await scheduledDigest({ loadConfig, openStore: (options) => getStore(options) });
};

export const config = { schedule: '*/15 * * * *' };
