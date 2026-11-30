/**
 * The job user's processes and files (AC-14). The capture and veraPDF run as
 * a user of the mount's own (uid 10002 in the image: neither root nor 10001,
 * the checker's TeX user). After every job, every process of that uid is
 * killed and its files directly in /tmp, /var/tmp and /dev/shm are removed;
 * the checker does the same for uid 10001 only, so neither touches the other.
 */
import { execFile } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

/** The pids whose real uid is `uid`. */
export function pidsOf(uid: number, procRoot = '/proc'): number[] {
  let names: string[];
  try {
    names = readdirSync(procRoot);
  } catch {
    return [];
  }
  const out: number[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const m = /^Uid:\s+(\d+)/m.exec(readFileSync(path.join(procRoot, name, 'status'), 'utf8'));
      if (m && Number(m[1]) === uid) out.push(Number(name));
    } catch {
      /* the process ended meanwhile */
    }
  }
  return out;
}

/** Kills every process whose real uid is `uid`. Returns how many. Refuses root and the checker's TeX user. */
export function killUid(uid: number, procRoot = '/proc', kill: (pid: number) => void = (pid) => process.kill(pid, 'SIGKILL')): number {
  if (uid === 0 || uid === 10001) throw new Error('refusing to kill root\'s or the checker\'s processes');
  let killed = 0;
  for (const pid of pidsOf(uid, procRoot)) {
    try {
      kill(pid);
      killed++;
    } catch {
      /* gone */
    }
  }
  return killed;
}

/** True when a `status` text is a live task (not a zombie or dead) with `uid` as its real, effective, saved or file uid. Pure. */
export function liveTaskOf(status: string, uid: number): boolean {
  const state = /^State:\s+(\S)/m.exec(status)?.[1];
  if (state === 'Z' || state === 'X' || state === 'x') return false;
  const ids = /^Uid:\s+(.+)$/m.exec(status)?.[1].trim().split(/\s+/).map(Number) ?? [];
  return ids.includes(uid);
}

/**
 * The pids with a live task of `uid` (any thread, any of its uids; R2.1-2).
 * A zombie is not counted: it runs nothing and holds no file.
 */
export function liveProcessesOf(uid: number, procRoot = '/proc'): number[] {
  let names: string[];
  try {
    names = readdirSync(procRoot);
  } catch {
    return [];
  }
  const out: number[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let tasks: string[];
    try {
      tasks = readdirSync(path.join(procRoot, name, 'task'));
    } catch {
      tasks = [];
    }
    const files = tasks.length ? tasks.map((t) => path.join(procRoot, name, 'task', t, 'status')) : [path.join(procRoot, name, 'status')];
    for (const f of files) {
      try {
        if (liveTaskOf(readFileSync(f, 'utf8'), uid)) {
          out.push(Number(name));
          break;
        }
      } catch {
        /* the task ended meanwhile */
      }
    }
  }
  return out;
}

/**
 * The in-uid kill (R2.3-1, R2.3-2, D-59). Perl, started as root with an empty
 * environment, drops to the job user inside its own process and never execs
 * afterwards: supplementary groups, then the gid, then the uid (POSIX::setgid
 * and POSIX::setuid as root set the real, effective and saved ids together,
 * setuid(2)). It then checks the real and effective uid, the real and
 * effective gid and the groups; the saved ids are not read back, as Perl
 * has no call for them (R2.F-2). A process whose uid
 * changed this way is not dumpable, so the job user can neither read its
 * /proc/<pid>/environ nor ptrace it (and it has no environment to read). It
 * then sends SIGKILL to -1: every process the job user may signal in this PID
 * namespace, children forked a moment ago included, but not itself. Exit 0
 * once the kill has been sent; 2 when it could not become the job user.
 * Anything else (killed, stopped until root's time limit) is no proof.
 */
export const KILL_HELPER =
  'use POSIX (); my ($u, $g) = map { int } @ARGV; ($u > 0 && $g > 0) or exit 2; $) = "$g $g"; POSIX::setgid($g) or exit 2; POSIX::setuid($u) or exit 2; ($< == $u && $> == $u && $( == $g && $) == $g) or exit 2; for (split / /, $)) { $_ == $g or exit 2 } kill("KILL", -1); exit 0;';

/** Perl by absolute path: the helper's environment is empty, so nothing is looked up in a PATH. */
export const PERL = '/usr/bin/perl';

/** Runs a command, resolving with its exit code (null when killed, timed out or not started). */
export type RunAsync = (cmd: string, args: string[], opts: { timeout: number; killSignal: NodeJS.Signals; env?: Record<string, string> }) => Promise<number | null>;

/**
 * Runs a command asynchronously, so a helper that is stopped or slow never
 * holds the hub's thread (R2.2-3). The child gets `opts.env` and nothing
 * else: an empty environment when none is given, never the hub's own, which
 * holds its secrets (R2.3-1).
 */
export const runAsync: RunAsync = (cmd, args, opts) =>
  new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout: opts.timeout, killSignal: opts.killSignal, env: { ...opts.env }, windowsHide: true }, (err) => {
      if (!err) return resolve(0);
      const e = err as NodeJS.ErrnoException & { code?: unknown; killed?: boolean; signal?: unknown };
      // Killed (by root's time limit or by anyone else) is no exit code of the command's own.
      if (e.killed || e.signal) return resolve(null);
      resolve(typeof e.code === 'number' ? e.code : null);
    });
    child.stdin?.end();
  });

/**
 * Kills every process of `uid` from inside the uid (KILL_HELPER), which
 * reaches children forked a moment ago that a scan of /proc from outside can
 * miss (R2.1-2, R2.3-2). Asynchronous; root kills the helper after 2 s.
 * Resolves with the helper's exit code: 0 only when it became the job user
 * and sent the kill (the image tests check that it really kills).
 */
export async function killAsUser(uid: number, gid: number, run: RunAsync = runAsync): Promise<number | null> {
  if (uid === 0 || uid === 10001) throw new Error('refusing to kill root\'s or the checker\'s processes');
  return run(PERL, ['-e', KILL_HELPER, String(uid), String(gid)], { timeout: 2_000, killSignal: 'SIGKILL', env: {} });
}

export interface StopDeps {
  procRoot?: string;
  /** Kills from inside the uid (killAsUser); its result is the helper's exit code. */
  killAs?: (uid: number, gid: number) => Promise<number | null> | number | null;
  /** Kills one pid as root. */
  kill?: (pid: number) => void;
  pause?: (ms: number) => Promise<void>;
  passes?: number;
}

/**
 * Stops every process of the job user and checks that none is left
 * (R2.1-2, R2.3-2, D-48, D-59). Each pass runs the in-uid kill first,
 * whatever a scan would see, then reads every task, and kills by pid as root
 * whatever that scan still finds. A scan that sees no live task proves the
 * uid empty only when it follows an in-uid kill that ended by itself with
 * exit code 0: a helper that the uid stopped or killed, or one that could not
 * become the job user, proves nothing, and the loop goes on. `clear` is false
 * when no pass gave that proof: the caller then fails closed (no delete of
 * the user's folders, no further job). `passes` is how many passes ran.
 */
export async function stopUid(uid: number, gid: number, d: StopDeps = {}): Promise<{ clear: boolean; killed: number; passes: number; alive: boolean }> {
  if (uid === 0 || uid === 10001) throw new Error('refusing to kill root\'s or the checker\'s processes');
  const procRoot = d.procRoot ?? '/proc';
  const killAs = d.killAs ?? killAsUser;
  const kill = d.kill ?? ((pid: number) => process.kill(pid, 'SIGKILL'));
  const pause = d.pause ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const passes = d.passes ?? 10;
  let killed = 0;
  // Whether the last pass still saw a live task: with `clear` false and this false, nothing of the uid was seen
  // alive and only the in-uid kill's proof is missing (the helper could not start, R2.F-1).
  let alive = false;
  for (let pass = 0; pass < passes; pass++) {
    let proof = false;
    try {
      proof = (await killAs(uid, gid)) === 0;
    } catch {
      /* no helper: no proof; the kill by pid below still runs */
    }
    const live = liveProcessesOf(uid, procRoot);
    if (live.length === 0 && proof) return { clear: true, killed, passes: pass + 1, alive: false };
    alive = live.length > 0;
    for (const pid of live) {
      try {
        kill(pid);
        killed++;
      } catch {
        /* gone */
      }
    }
    await pause(50);
  }
  return { clear: false, killed, passes, alive };
}

/** Removes every entry owned by `uid` directly inside each of `dirs`. Returns how many. */
export function sweepOwned(dirs: string[], uid: number): number {
  if (uid === 0 || uid === 10001) throw new Error('refusing to sweep root\'s or the checker\'s files');
  let removed = 0;
  for (const dir of dirs) {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const p = path.join(dir, name);
      try {
        if (lstatSync(p).uid === uid) {
          rmSync(p, { recursive: true, force: true });
          removed++;
        }
      } catch {
        /* gone meanwhile */
      }
    }
  }
  return removed;
}

/** The argv that runs `argv` as `uid:gid` with no supplementary groups. `noNewPrivs` only where no sandbox helper needs privileges (veraPDF, not Chromium: AC-14). */
export function asUser(argv: string[], uid: number, gid: number, noNewPrivs: boolean): string[] {
  return ['setpriv', `--reuid=${uid}`, `--regid=${gid}`, '--clear-groups', ...(noNewPrivs ? ['--no-new-privs'] : []), '--inh-caps=-all', '--', ...argv];
}
