/**
 * A process of its own for the tests that must see whether the hub ends
 * (guard.test.ts, process.test.ts). It starts in backend-hub/ whatever folder
 * vitest runs from; `ready` waits for a line of stdout that matches, and
 * fails at once, with the child's stderr, if the child ends first. Every child
 * is killed in `killChildren`, which each test file calls in an afterEach.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const HUB_DIR = fileURLToPath(new URL('..', import.meta.url));

export interface Child {
  proc: ChildProcess;
  /** The child's exit code once it has ended (-1 for a signal), else null. */
  exited: () => number | null;
  stdout: () => string;
  stderr: () => string;
  /** The first stdout line that matches, or a rejection with stderr when the child ends or fails first. */
  ready: (match: RegExp) => Promise<RegExpExecArray>;
  /** Resolves with the exit code when the child ends. */
  ended: Promise<number>;
}

const children = new Set<ChildProcess>();

export function startChild(args: string[], env: NodeJS.ProcessEnv): Child {
  const proc = spawn(process.execPath, args, { cwd: HUB_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(proc);
  let exited: number | null = null;
  let out = '';
  let err = '';
  proc.stderr!.on('data', (d) => (err += String(d)));
  const lines: string[] = [];
  const waiting = new Set<() => void>();
  createInterface({ input: proc.stdout! }).on('line', (line) => {
    out += `${line}\n`;
    lines.push(line);
    for (const w of waiting) w();
  });
  const ended = new Promise<number>((resolve) => {
    proc.on('exit', (code) => {
      exited = code ?? -1;
      for (const w of waiting) w();
      resolve(exited);
    });
    proc.on('error', (e) => {
      err += `spawn failed: ${e.message}\n`;
      exited = -1;
      for (const w of waiting) w();
      resolve(-1);
    });
  });
  const ready = (match: RegExp) =>
    new Promise<RegExpExecArray>((resolve, reject) => {
      const check = () => {
        for (const line of lines) {
          const m = match.exec(line);
          if (m) {
            waiting.delete(check);
            return resolve(m);
          }
        }
        if (exited !== null) {
          waiting.delete(check);
          reject(new Error(`the child ended (${exited}) before it printed ${match}; stderr:\n${err}`));
        }
      };
      waiting.add(check);
      check();
    });
  return { proc, exited: () => exited, stdout: () => out, stderr: () => err, ready, ended };
}

export function killChildren(): void {
  for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill('SIGKILL');
  children.clear();
}
