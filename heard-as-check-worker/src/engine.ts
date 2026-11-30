/**
 * The CI check's engine (AC-66, DECISIONS.md D-132): Heard-As Check's own
 * `core/` (heard-as-check/src/core/ci.ts, the code the page runs), in a Node
 * process of its own that the runner starts as the job user, after veraPDF
 * has ended and while the job still holds the hub's lock. So the hub's one
 * thread never runs the engine, the memory monitor and the job's 90 seconds
 * cover it, and the clean-up after the job ends it with the job user's other
 * processes.
 *
 *   node engine.ts <core folder>      stdin: one JSON line (the CI input), then the capture's bytes
 *                                      stdout: {"ok":true,"result":…,"run":…} or {"ok":false,"reason":…}
 *
 * `core/` imports its files without an extension and its two JSON files
 * without an import attribute, as Vite reads them; the two hooks below let
 * Node 24's type stripping load it unchanged, only inside that folder.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** stdin is refused past this: the capture's cap (20 MB), its head, and the CI input (a baseline's faults are 200 kB at most). */
export const ENGINE_INPUT_BYTES = 21 * 1024 * 1024 + 512 * 1024;

/** The two hooks that load `core/` as Vite does, for files under `base` only. */
export function coreHooks(base: string) {
  const root = base.endsWith('/') ? base : `${base}/`;
  return {
    resolve(spec: string, ctx: { parentURL?: string }, next: (s: string, c: { parentURL?: string }) => unknown) {
      if (ctx.parentURL?.startsWith(root) && /^\.\.?\//.test(spec) && !/\.(ts|json)$/.test(spec)) return next(`${spec}.ts`, ctx);
      return next(spec, ctx);
    },
    load(url: string, ctx: unknown, next: (u: string, c: unknown) => unknown) {
      if (url.startsWith(root) && url.endsWith('.json')) {
        // JSON.parse first: a file that is not JSON fails here, never as code.
        const value = JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as unknown;
        return { format: 'module', source: `export default ${JSON.stringify(value)};`, shortCircuit: true };
      }
      return next(url, ctx);
    },
  };
}

/** Splits the engine's stdin into the CI input and the capture's text. Throws on anything else. Pure. */
export function splitInput(buf: Buffer): { input: unknown; payload: string } {
  const nl = buf.indexOf(0x0a);
  if (nl < 0) throw new Error('no input line');
  return { input: JSON.parse(buf.subarray(0, nl).toString('utf8')) as unknown, payload: buf.subarray(nl + 1).toString('utf8') };
}

interface CiModule {
  ciCheck: (text: string, input: unknown, sha256: (s: string) => string) => { result: unknown; run: unknown };
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of process.stdin as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > ENGINE_INPUT_BYTES) throw new Error('input over the cap');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

/** Runs one check and writes its one line. Exits 0 with ok, 3 when the input or the result could not be read. */
export async function main(coreDir: string): Promise<void> {
  const base = pathToFileURL(coreDir.endsWith('/') ? coreDir : `${coreDir}/`).href;
  registerHooks(coreHooks(base) as Parameters<typeof registerHooks>[0]);
  const ci = (await import(`${base}ci.ts`)) as CiModule;
  let out: string;
  try {
    const { input, payload } = splitInput(await readStdin());
    const { result, run } = ci.ciCheck(payload, input, sha256);
    out = JSON.stringify({ ok: true, result, run });
  } catch {
    out = JSON.stringify({ ok: false, reason: 'unreadable' });
    process.exitCode = 3;
  }
  await new Promise<void>((r) => process.stdout.write(out, () => r()));
}

/* c8 ignore next 3 -- the process's own entry; the runner's tests start it */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main(process.argv[2] ?? '');
}
