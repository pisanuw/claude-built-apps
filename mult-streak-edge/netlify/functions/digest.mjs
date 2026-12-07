// Netlify Scheduled Function: mult-streak's idle digest, every 15 minutes
// (owner, 7 December 2026, question 4). It reads the players the API function
// recorded in the Netlify Blobs store and sends at most one digest, with the
// same rules and wording as the hub's sweep (src/blobs.ts, runDigest, which
// calls src/email.ts's sendDigest). Netlify stops a scheduled run after 30
// seconds; one run's work is bounded far inside that (src/blobs.ts, LIMITS),
// and the email's request gives up after 10 seconds. Without RESEND_API and
// ADMIN_EMAIL it does nothing. It runs only on the published deploy.
import { getStore } from '@netlify/blobs';
import { loadConfig } from '../../dist/config.js';
import { NoopEmailer, ResendEmailer } from '../../dist/email.js';
import { blobsConsistency, runDigest, STORE_NAME } from '../../dist/blobs.js';

const SEND_TIMEOUT_MS = 10_000;

export default async () => {
  const log = (m) => console.warn('[digest]', m);
  try {
    const settings = loadConfig();
    const emailer =
      settings.resendApiKey && settings.adminEmail
        ? new ResendEmailer({
            apiKey: settings.resendApiKey,
            from: settings.fromEmail,
            to: settings.adminEmail,
            fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }),
          })
        : new NoopEmailer();
    if (!emailer.enabled) return;
    const blobs = getStore({ name: STORE_NAME, consistency: blobsConsistency() });
    const sent = await runDigest({ blobs, emailer, idleMs: settings.idleMinutes * 60_000, now: Date.now(), log });
    if (sent > 0) console.log(`[digest] sent a digest of ${sent} player(s)`);
  } catch (err) {
    log(`the run could not start (${err instanceof Error ? err.name : typeof err})`);
  }
};

export const config = { schedule: '*/15 * * * *' };
