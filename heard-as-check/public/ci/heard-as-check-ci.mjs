#!/usr/bin/env node
// Heard-As Check's CI step (https://heard-as-check.hintwise.org). No dependencies: Node 20 or later.
//
//   HEARD_AS_CHECK_KEY=hac_… node heard-as-check-ci.mjs [--document <name>] [--fail-on warning] [--summary <file>] <file.pdf>…
//
// Each PDF is checked against its document's baseline: the document named by
// --document (one file only), else the file's path. The first run of a
// document is its baseline. The service is found through
// https://heard-as-check.hintwise.org/ci/endpoint.json, unless
// HEARD_AS_CHECK_URL is set. The key is sent only in the Authorization
// header, never in a URL, and never printed.
//
// Exit codes: 0 every file passed; 1 a file has a new fault (an error, or a
// warning with --fail-on warning); 2 a file could not be checked (the key, the
// daily limit, the service, the network, an unreadable answer). A 2 wins over
// a 1, so a check that did not run is never read as a pass.
//
// Simulated from pdf.js in Chromium; evaluation, not certification.

import { appendFileSync, readFileSync, statSync } from 'node:fs';

export const PAGE = 'https://heard-as-check.hintwise.org';
const MAX_BYTES = 10 * 1024 * 1024;
/** A busy checker (503) is tried again for at most five minutes of waiting. */
export const BUSY_BUDGET_MS = 5 * 60_000;
/** A check is followed for at most ten minutes. */
const FOLLOW_MS = 10 * 60_000;
const POLL_MS = 2_000;
const REQUEST_MS = 120_000;

class Stop extends Error {
  constructor(message, reset) {
    super(message);
    this.reset = reset ?? null;
  }
}

function args(argv) {
  const o = { document: null, failOn: 'error', summary: null, files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--document') o.document = argv[++i] ?? '';
    else if (a === '--fail-on') o.failOn = argv[++i] ?? '';
    else if (a === '--summary') o.summary = argv[++i] ?? '';
    else if (a === '--help' || a === '-h') o.help = true;
    else o.files.push(a);
  }
  return o;
}

/** A file's path as a document name: 1 to 80 letters, digits, spaces, ".", "_", "-" and "/". */
export function documentName(file) {
  const name = file.replace(/\\/g, '/').replace(/^\.\//, '').replace(/[^\p{L}\p{N} ._/-]/gu, '_');
  return [...name].slice(-80).join('');
}

async function call(url, init, label) {
  try {
    // HEARD_AS_CHECK_TIMEOUT_MS sets a shorter or longer limit for one request (120 s).
    return await fetch(url, { ...init, signal: AbortSignal.timeout(Number(process.env.HEARD_AS_CHECK_TIMEOUT_MS) || REQUEST_MS) });
  } catch (e) {
    const why = e?.name === 'TimeoutError' ? 'it did not answer in time' : `the connection failed (${e?.cause?.code ?? e?.message ?? 'unknown'})`;
    throw new Stop(`Could not reach Heard-As Check for ${label}: ${why}.`);
  }
}

async function bodyOf(r) {
  const text = await r.text().catch(() => null);
  if (text === null) throw new Stop('The answer was cut off.');
  try {
    return JSON.parse(text);
  } catch {
    throw new Stop(`The answer could not be read (HTTP ${r.status}).`);
  }
}

function resetOf(r) {
  const s = Number(r.headers.get('retry-after'));
  return Number.isFinite(s) && s > 0 ? new Date(Date.now() + s * 1000).toISOString() : null;
}

/** Where the service is: HEARD_AS_CHECK_URL, else the page's /ci/endpoint.json. */
export async function endpoint(env = process.env) {
  if (env.HEARD_AS_CHECK_URL) return env.HEARD_AS_CHECK_URL.replace(/\/+$/, '');
  const page = (env.HEARD_AS_CHECK_PAGE || PAGE).replace(/\/+$/, '');
  const r = await call(`${page}/ci/endpoint.json`, {}, 'the service address');
  if (!r.ok) throw new Stop(`Could not find the service: ${page}/ci/endpoint.json answered HTTP ${r.status}.`);
  const b = await bodyOf(r);
  if (typeof b?.url !== 'string' || !/^https?:\/\//.test(b.url)) throw new Stop('Could not find the service: endpoint.json has no address.');
  return b.url.replace(/\/+$/, '');
}

/**
 * Checks one file and returns the service's answer. `wait(ms)` waits between
 * tries; tests pass their own.
 */
export async function checkFile(base, key, file, document, failOn, wait) {
  const bytes = readFileSync(file);
  const q = new URLSearchParams({ document });
  if (failOn !== 'error') q.set('failOn', failOn);
  let lost = 0;
  for (;;) {
    // Submit, trying again on a busy checker.
    let id = null;
    for (let waited = 0; ; ) {
      const r = await call(`${base}/api/ci/runs?${q}`, { method: 'POST', body: bytes, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/pdf' } }, file);
      if (r.status === 202) {
        const b = await bodyOf(r);
        if (typeof b?.id !== 'string') throw new Stop('The answer could not be read (no job id).');
        id = b.id;
        break;
      }
      const b = await bodyOf(r).catch(() => ({}));
      const said = typeof b?.error === 'string' ? b.error : `HTTP ${r.status}`;
      // "Not available" (the mount's reason, or the hub stand-in's words) will not pass by waiting: exit 2 now.
      const unavailable = b?.reason === 'unavailable' || said === 'The checker is not available.';
      if (r.status === 503 && !unavailable) {
        const s = Number(r.headers.get('retry-after'));
        const ms = Math.min(60_000, Math.max(5_000, Number.isFinite(s) && s > 0 ? s * 1000 : 30_000));
        if (waited + ms > BUSY_BUDGET_MS) throw new Stop(`The checker stayed busy for 5 minutes: ${said}`, resetOf(r));
        waited += ms;
        await wait(ms);
        continue;
      }
      throw new Stop(said, r.status === 429 ? resetOf(r) : null);
    }
    // Follow the check.
    // Followed by the clock: the 10 minutes are real time, whatever the waits between polls.
    const followFrom = Date.now();
    for (;;) {
      if (Date.now() - followFrom > FOLLOW_MS) throw new Stop('The check took longer than 10 minutes.');
      await wait(POLL_MS);
      const r = await call(`${base}/api/ci/runs/${id}`, { headers: { authorization: `Bearer ${key}` } }, file);
      if (r.status === 202) continue;
      if (r.status === 404 && lost === 0) {
        // The service restarted and lost the job: tried once more.
        lost++;
        break;
      }
      const b = await bodyOf(r);
      if (r.status === 200 && (b?.status === 'pass' || b?.status === 'fail') && typeof b.summary === 'string') return b;
      throw new Stop(typeof b?.error === 'string' ? b.error : `The answer could not be read (HTTP ${r.status}).`);
    }
  }
}

export async function main(argv = process.argv.slice(2), env = process.env, out = (s) => process.stdout.write(s), wait = (ms) => new Promise((r) => setTimeout(r, env.HEARD_AS_CHECK_TEST_WAIT_MS !== undefined ? Number(env.HEARD_AS_CHECK_TEST_WAIT_MS) : ms))) {
  const o = args(argv);
  if (o.help || !o.files.length) {
    out('Usage: HEARD_AS_CHECK_KEY=hac_… node heard-as-check-ci.mjs [--document <name>] [--fail-on warning] [--summary <file>] <file.pdf>…\n');
    return o.help ? 0 : 2;
  }
  const key = env.HEARD_AS_CHECK_KEY ?? '';
  if (!/^hac_[A-Za-z0-9]{32}$/.test(key)) {
    out('Heard-As Check: HEARD_AS_CHECK_KEY is not set to an API key (hac_ and 32 letters or digits). Create one on the Keys and CI screen.\n');
    return 2;
  }
  if (o.failOn !== 'error' && o.failOn !== 'warning') {
    out('Heard-As Check: --fail-on is error or warning.\n');
    return 2;
  }
  if (o.document !== null && o.files.length !== 1) {
    out('Heard-As Check: --document names one file; without it each file is its own document, named by its path.\n');
    return 2;
  }
  let code = 0;
  const summaries = [];
  let base;
  try {
    base = await endpoint(env);
  } catch (e) {
    out(`Heard-As Check: ${e.message}\n`);
    return 2;
  }
  for (const file of o.files) {
    const document = o.document ?? documentName(file);
    try {
      if (statSync(file).size > MAX_BYTES) throw new Stop(`${file} is larger than 10 MB, the limit for one check.`);
      const r = await checkFile(base, key, file, document, o.failOn, wait);
      out(`\n${r.summary}\n`);
      summaries.push(r.summary);
      if (r.status === 'fail' && code === 0) code = 1;
    } catch (e) {
      const reset = e instanceof Stop && e.reset ? ` Try again after ${e.reset}.` : '';
      const line = `Heard-As Check could not check ${file} (document "${document}"): ${e instanceof Stop || e?.code === 'ENOENT' ? e.message : 'an unexpected error.'}${reset}`;
      out(`\n${line}\n`);
      summaries.push(`${line}\n`);
      code = 2;
    }
  }
  if (o.summary) appendFileSync(o.summary, `${summaries.join('\n---\n\n')}\n`);
  out(`\nHeard-As Check: exit ${code} (${code === 0 ? 'every file passed' : code === 1 ? 'a new fault was found' : 'a file could not be checked'}).\n`);
  return code;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('heard-as-check-ci.mjs')) {
  main().then(
    (c) => (process.exitCode = c),
    (e) => {
      process.stdout.write(`Heard-As Check: ${e?.message ?? e}\n`);
      process.exitCode = 2;
    },
  );
}
