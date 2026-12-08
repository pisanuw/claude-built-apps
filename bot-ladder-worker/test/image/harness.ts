/**
 * Runs probe.ts inside the hub's image (backend-hub:dev, or HUB_IMAGE) as Render runs it, at 0.5 CPU and 512 MB,
 * with a pids limit (knowledge/README.md, 2026-11-28) and no network, this folder mounted read-only at /probe, and
 * the hub's env as backend-hub/deploy/target.yml deploys it (CR-21: MALLOC_ARENA_MAX=2 among it). HUB_ENV_LEAVE_OUT,
 * a comma-separated list of names, runs without them (the measurement without MALLOC_ARENA_MAX, D-127).
 * Asynchronous, so a long run does not block vitest's worker (knowledge/README.md, 2026-11-29). Build the image from
 * the repository's root first: docker build -f backend-hub/Dockerfile -t backend-hub:dev .
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const IMAGE = process.env.HUB_IMAGE ?? 'backend-hub:dev';
export const PIDS_LIMIT = '1024';
const HERE = fileURLToPath(new URL('.', import.meta.url));

/** The top-level `env` block of backend-hub/deploy/target.yml: its `  NAME: value` lines, quotes taken off. */
export function targetEnv(): Record<string, string> {
  const text = readFileSync(new URL('../../../backend-hub/deploy/target.yml', import.meta.url), 'utf8');
  const block = /^env:\n((?:(?: {2}.*)?\n)+?)(?=^\S)/m.exec(text);
  if (!block) throw new Error('target.yml has no env block');
  const env: Record<string, string> = {};
  for (const m of block[1].matchAll(/^ {2}([A-Z][A-Z0-9_]*): (.*)$/gm)) env[m[1]] = m[2].trim().replace(/^'(.*)'$/, '$1');
  return env;
}

/** `docker run`'s `-e` arguments for that env, without the names in `leaveOut` (comma-separated). */
export function envOf(leaveOut: string): string[] {
  const out = new Set(leaveOut.split(',').map((x) => x.trim()).filter(Boolean));
  return Object.entries(targetEnv()).filter(([k]) => !out.has(k)).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
}

export interface ProbeRun {
  lines: Record<string, unknown>[];
  ms: number;
  stderr: string;
}

/**
 * Half a CPU: `--cpus 0.5` is Docker's form, a CFS quota of 50 ms in each period of 100 ms, so a thread can be paused
 * for up to about 50 ms whatever its own work (D-73). With `periodMs` the same half CPU is given in shorter periods
 * (a quota of half of each), which shortens those pauses and leaves the work the same.
 */
export function runProbe(suite: string, opts: { periodMs?: number; timeoutMs?: number } = {}): Promise<ProbeRun> {
  const cpu = opts.periodMs ? ['--cpu-period', String(opts.periodMs * 1000), '--cpu-quota', String(opts.periodMs * 500)] : ['--cpus', '0.5'];
  const timeoutMs = opts.timeoutMs ?? 600_000;
  const args = ['run', '--rm', ...cpu, '--memory', '512m', '--memory-swap', '512m', '--pids-limit', PIDS_LIMIT, '--network', 'none',
    ...envOf(process.env.HUB_ENV_LEAVE_OUT ?? ''), '-v', `${HERE}:/probe:ro`, '--entrypoint', 'node', IMAGE, '--disable-warning=ExperimentalWarning', '/probe/probe.ts', suite];
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    execFile('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${suite}: ${err.message}\n${stderr.slice(-2000)}`));
      const lines = stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Record<string, unknown>);
      resolve({ lines, ms: Date.now() - t0, stderr });
    });
  });
}
