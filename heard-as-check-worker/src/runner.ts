/**
 * Runs one job's driver (driver.ts) from the hub's process and watches it
 * (AC-20, AC-22, D-32, D-34): the driver runs at nice 10 with an OOM score of
 * 1000, so the hub's timer and the hub itself come first; the memory monitor
 * samples every 100 ms and kills the job when its non-file memory passes the
 * threshold, or the container's non-reclaimable memory passes the backstop;
 * the job is killed at its 90-second limit and when it is cancelled; its
 * output is taken as bytes, never parsed, and refused past the cap. After
 * every job, every process of the job user is killed and its stray files
 * are removed.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import type { DriverArgs, DriverMessage } from './driver.ts';
import { LIMITS, type Config } from './config.ts';
import type { Logger } from './log.ts';
import { findCgroup, Monitor, type Kill } from './memory.ts';
import { MESSAGES } from './messages.ts';
import { asUser, stopUid, sweepOwned } from './sandbox.ts';

export type Reason =
  | 'password'
  | 'unreadable'
  | 'output-cap'
  | 'tree-cap'
  | 'timeout'
  | 'memory'
  | 'container-memory'
  | 'cancelled'
  | 'chrome-failed'
  | 'no-sandbox'
  | 'engine-failed'
  | 'internal';

export interface RunRequest {
  id: string;
  file: string;
  jobDir: string;
  verapdf: boolean;
  /** The self-test's heading (DriverArgs.expect). */
  expect?: string;
  onStage?: (stage: 'reading' | 'validating') => void;
  signal?: AbortSignal;
  /** True when the caller ran prepare() for this job just before (Jobs does): run() then does not check again (R2.3-5). */
  prepared?: boolean;
  /**
   * A CI check (AC-66): once veraPDF has ended, the engine reads the capture's bytes with this input line (JSON, no
   * newline), as the job user and inside the job's limits, and the job's output is the engine's answer, not the capture.
   */
  ci?: { input: string };
}

export interface RunSummary {
  ms: number;
  peakJobBytes: number;
  peakContainerBytes: number;
  monitorMaxGapMs: number;
  monitorSamples: number;
  driver: Record<string, unknown> | null;
}

/** `clean` is false when a process of the job user outlived the clean-up: the job's folder must not be deleted (R2.1-2). */
export type RunOutcome =
  | { ok: true; output: Buffer; summary: RunSummary; clean?: boolean }
  | { ok: false; reason: Reason; message: string; summary: RunSummary; detail?: string; clean?: boolean };

export interface Runner {
  run(req: RunRequest): Promise<RunOutcome>;
  /** The check before a job, run before the job's file is handed to the job user: false refuses the job (R2.2-2). */
  prepare?(id: string): Promise<boolean>;
  /** True once a process of the job user could not be stopped: no job runs again in this process (R2.1-2, D-48). */
  unsafe?(): boolean;
  /** Why unsafe() is true: a process of the job user was seen alive, or the in-uid kill never ran and nothing proves it (R2.F-1). */
  unsafeReason?(): 'job-user-alive' | 'kill-helper-failed';
}

/** What a clean-up did; `clear` is false when a process of the job user is still alive. */
export interface Cleanup {
  killed: number;
  removed: number;
  clear?: boolean;
  /** With `clear` false: whether a live process of the job user was seen (else the in-uid kill never proved the uid empty, R2.F-1). */
  alive?: boolean;
}

/** The words for a failed job (the Check screen's messages, SPEC section 4). Pure. */
export function messageFor(reason: Reason): string {
  switch (reason) {
    case 'password':
      return MESSAGES.password;
    case 'unreadable':
      return MESSAGES.unreadable;
    case 'output-cap':
    case 'tree-cap':
      return MESSAGES.tooLarge;
    case 'timeout':
      return MESSAGES.timeout;
    case 'memory':
    case 'container-memory':
      return MESSAGES.memory;
    case 'cancelled':
      return MESSAGES.cancelled;
    case 'engine-failed':
      return MESSAGES.engineFailed;
    default:
      return MESSAGES.internal;
  }
}

/** The engine's answer is refused past this (a CI answer holds at most 200 kB of faults, twice). */
export const ENGINE_OUTPUT_BYTES = 4 * 1024 * 1024;
/** The engine's V8 heap: under the job's 300 MB kill on non-file memory, so V8 stops first and says so. */
export const ENGINE_HEAP_MB = 256;

export interface EngineSpawn {
  /** The command and its arguments, as they will run. */
  argv: string[];
}

/**
 * The engine's command (D-132): Node with a bounded heap and no code from
 * strings, run as the job user with no new privileges and no groups when the
 * runner is root (setpriv, as veraPDF), else as the runner's own user (tests).
 * Pure.
 */
export function engineArgv(o: { node: string; enginePath: string; coreDir: string; uid: number; gid: number; root: boolean }): string[] {
  const argv = [o.node, '--disable-warning=ExperimentalWarning', `--max-old-space-size=${ENGINE_HEAP_MB}`, '--disallow-code-generation-from-strings', o.enginePath, o.coreDir];
  return o.root ? asUser(argv, o.uid, o.gid, true) : argv;
}

export type EngineOutcome = { ok: true; output: Buffer } | { ok: false; reason: Reason };

/**
 * Runs the engine on `payload` with the CI input line, and takes its one line
 * of answer as bytes (never parsed here). `started` hands the child to the
 * caller, which kills it with the job. The environment is a PATH and a
 * locale, never the hub's (R2.3-1); the working folder is `/`.
 */
export function runEngine(argv: string[], input: string, payload: Buffer, started: (c: ChildProcess) => void, spawnFn: typeof spawn = spawn): Promise<EngineOutcome> {
  return new Promise((resolve) => {
    const child = spawnFn(argv[0], argv.slice(1), { stdio: ['pipe', 'pipe', 'ignore'], detached: true, cwd: '/', env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' } });
    started(child);
    if (child.pid) {
      try {
        setPriority(child.pid, 10);
      } catch {
        /* not permitted */
      }
      try {
        writeFileSync(`/proc/${child.pid}/oom_score_adj`, '1000');
      } catch {
        /* not on Linux, or not permitted */
      }
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    child.stdout?.on('data', (b: Buffer) => {
      size += b.length;
      if (size > ENGINE_OUTPUT_BYTES) {
        over = true;
        try {
          child.kill('SIGKILL');
        } catch {
          /* gone */
        }
        return;
      }
      chunks.push(b);
    });
    // A closed stdin (the engine ended early) is not an error of the job's own.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(Buffer.concat([Buffer.from(`${input}\n`, 'utf8'), payload]));
    child.on('error', () => resolve({ ok: false, reason: 'engine-failed' }));
    child.on('close', (code, signal) => {
      if (over) return resolve({ ok: false, reason: 'output-cap' });
      if (code === 0) return resolve({ ok: true, output: Buffer.concat(chunks) });
      // V8 out of its heap aborts the process (SIGABRT, or 134 through setpriv).
      if (signal === 'SIGABRT' || code === 134) return resolve({ ok: false, reason: 'memory' });
      resolve({ ok: false, reason: code === 3 ? 'unreadable' : 'engine-failed' });
    });
  });
}

export interface DriverRunnerOptions {
  cfg: Pick<Config, 'jobUid' | 'jobGid' | 'chrome' | 'verapdfHome' | 'pdfjsDir' | 'sweepDirs' | 'cgroupDir' | 'jobMs'> & { fontconfigFile?: string };
  staticDir: string;
  driverPath: string;
  log: Logger;
  /** For tests: the process to start instead of node driver.ts, and the monitor's readings. */
  spawnDriver?: (args: DriverArgs) => ChildProcess;
  read?: { job: () => number; container: () => number | null };
  limits?: Partial<Record<'killJobBytes' | 'killContainerBytes' | 'outputBytes' | 'treeNodes' | 'maxPages' | 'sampleMs' | 'windDownMs', number>>;
  /** For tests: the clean-up instead of stopUid and the sweep; `sweep` is false on the kill path (R2.3-4). */
  cleanup?: (o: { sweep: boolean }) => Cleanup | Promise<Cleanup>;
  /** The CI engine (engine.ts) and the core folder it loads (D-132). */
  engine?: { enginePath: string; coreDir: string };
  /** For tests: how the engine is started. */
  spawnEngine?: typeof spawn;
}

export class DriverRunner implements Runner {
  private readonly o: DriverRunnerOptions;
  private readonly limits: { -readonly [K in keyof typeof LIMITS]: number };

  constructor(o: DriverRunnerOptions) {
    this.o = o;
    this.limits = { ...LIMITS, ...o.limits };
  }

  private failedClosed = false;
  private failedCause: 'job-user-alive' | 'kill-helper-failed' = 'job-user-alive';

  /** True once a process of the job user outlived a clean-up (R2.1-2). */
  unsafe(): boolean {
    return this.failedClosed;
  }

  /** The true reason the runner failed closed (R2.F-1). */
  unsafeReason(): 'job-user-alive' | 'kill-helper-failed' {
    return this.failedCause;
  }

  /** The clean-ups, one at a time (R2.3-4). */
  private cleanups: Promise<unknown> = Promise.resolve();

  /**
   * Stops every process of the job user, checks that none is left, and only
   * then removes its files outside the job (AC-14, R2.1-2). When one is
   * left, nothing is deleted and the runner fails closed. Clean-ups run one
   * at a time, so no clean-up counts another's in-uid helper as a live task
   * of the job user (R2.3-4). With `decide` false (the kill path, while the
   * driver may still start veraPDF as the job user) it only kills: no sweep,
   * and its result never closes the runner (R2.2-1, R2.3-4).
   */
  cleanup(decide = true): Promise<Cleanup> {
    const next = this.cleanups.then(() => this.cleanupNow(decide));
    this.cleanups = next.catch(() => undefined);
    return next;
  }

  private async cleanupNow(decide: boolean): Promise<Cleanup> {
    const c = this.o.cleanup ? await this.o.cleanup({ sweep: decide }) : await this.stopAndSweep(decide);
    if (c.clear === false && decide) this.failClosed(c.alive === false ? 'kill-helper-failed' : 'job-user-alive');
    return c;
  }

  /** No job runs again in this process; the first cause is kept (R2.1-2, R2.F-1). */
  private failClosed(cause: 'job-user-alive' | 'kill-helper-failed'): void {
    if (this.failedClosed) return;
    this.failedClosed = true;
    this.failedCause = cause;
  }

  /** The check before a job: every process of the job user stopped, or the runner fails closed (R2.1-2, R2.2-2). */
  async prepare(id: string): Promise<boolean> {
    if (this.failedClosed) {
      // Every refused job is logged, not only the first (R2.3-5).
      this.o.log.log('job-user-alive', { job: id });
      return false;
    }
    const before = await this.cleanup();
    if (before.killed || before.removed) this.o.log.log('cleanup', { job: id, killed: before.killed, removed: before.removed });
    if (before.clear === false) this.o.log.log('job-user-alive', { job: id, reason: this.failedCause });
    return before.clear !== false && !this.failedClosed;
  }

  private async stopAndSweep(sweep: boolean): Promise<Cleanup> {
    const { jobUid, jobGid, sweepDirs } = this.o.cfg;
    const s = await stopUid(jobUid, jobGid);
    // A recursive delete as root while the job user can still swap a folder for a link is what R2.1-2 forbids.
    return { killed: s.killed, removed: s.clear && sweep ? sweepOwned(sweepDirs, jobUid) : 0, clear: s.clear, alive: s.alive };
  }

  private spawnDriver(args: DriverArgs): ChildProcess {
    if (this.o.spawnDriver) return this.o.spawnDriver(args);
    return spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--max-old-space-size=160', this.o.driverPath, JSON.stringify(args)], {
      stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
      detached: true,
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8' },
    });
  }

  async run(req: RunRequest): Promise<RunOutcome> {
    const t0 = Date.now();
    // Before the job: no process of the job user may be alive, or the new file would be within its reach (R2.1-2).
    // Jobs runs that check (prepare()) before it hands the file over and says so; a second one would be a whole
    // clean-up again (stopUid's passes and the sweep), so run() checks itself only when the caller did not (R2.3-5).
    let ready: boolean;
    if (req.prepared) {
      ready = !this.failedClosed;
      if (!ready) this.o.log.log('job-user-alive', { job: req.id });
    } else ready = await this.prepare(req.id);
    if (!ready) {
      return {
        ok: false,
        reason: 'internal',
        message: messageFor('internal'),
        summary: { ms: Date.now() - t0, peakJobBytes: 0, peakContainerBytes: 0, monitorMaxGapMs: 0, monitorSamples: 0, driver: null },
        detail: 'a process of the job user is alive',
        clean: false,
      };
    }
    const cfg = this.o.cfg;
    const args: DriverArgs = {
      file: req.file,
      jobDir: req.jobDir,
      uid: cfg.jobUid,
      gid: cfg.jobGid,
      chrome: cfg.chrome,
      staticDir: this.o.staticDir,
      pdfjsDir: cfg.pdfjsDir,
      verapdfHome: cfg.verapdfHome,
      deadline: t0 + cfg.jobMs - 1_000,
      outputCap: this.limits.outputBytes,
      nodeCap: this.limits.treeNodes,
      maxPages: this.limits.maxPages,
      verapdf: req.verapdf,
      ...(req.expect ? { expect: req.expect } : {}),
      ...(cfg.fontconfigFile && existsSync(cfg.fontconfigFile) ? { fontconfigFile: cfg.fontconfigFile } : {}),
    };
    return new Promise<RunOutcome>((resolve) => {
      const child = this.spawnDriver(args);
      if (child.pid) {
        // The job comes after the hub: lower priority, and the first the kernel kills if memory runs out (D-34).
        try {
          setPriority(child.pid, 10);
        } catch {
          /* not permitted: the job runs at the hub's priority */
        }
        try {
          writeFileSync(`/proc/${child.pid}/oom_score_adj`, '1000');
        } catch {
          /* not on Linux, or not permitted */
        }
      }
      let killed: Reason | null = null;
      // The CI engine, once started: killed with the job (as the job user it also goes with the clean-up's in-uid kill).
      let engine: ChildProcess | null = null;
      let engineOut: EngineOutcome | null = null;
      const killAll = (why: Reason) => {
        if (killed) return;
        killed = why;
        // The job user's processes first: their memory comes back at once, and Chromium's reaper, still
        // the driver's child, reaps them and ends, so nothing is left a zombie of the hub (D-44). The
        // driver then ends by itself; if it has not within the wind-down, its group is killed. This
        // clean-up only kills (no sweep while the driver lives), and finish()'s waits for it (R2.3-4).
        void this.cleanup(false);
        const stop = () => {
          try {
            if (engine?.pid) process.kill(-engine.pid, 'SIGKILL');
          } catch {
            /* gone */
          }
          try {
            if (child.pid) process.kill(-child.pid, 'SIGKILL');
          } catch {
            /* gone */
          }
          try {
            child.kill('SIGKILL');
          } catch {
            /* gone */
          }
        };
        if (this.limits.windDownMs <= 0 || engine) return stop();
        const backstop = setTimeout(stop, this.limits.windDownMs);
        child.once('close', () => clearTimeout(backstop));
      };
      const monitor = new Monitor({
        uid: cfg.jobUid,
        jobLimit: this.limits.killJobBytes,
        containerLimit: this.limits.killContainerBytes,
        periodMs: this.limits.sampleMs,
        cgroup: findCgroup(cfg.cgroupDir),
        read: this.o.read,
        // The kill first: a log line that throws must not leave the job running over its limit.
        onKill: (why: Kill, at) => {
          killAll(why);
          this.o.log.log('job-killed', { job: req.id, reason: why, jobMB: Math.round(at.job / 2 ** 20), containerMB: at.container === null ? undefined : Math.round(at.container / 2 ** 20) });
        },
      });
      monitor.start();
      const timer = setTimeout(() => killAll('timeout'), Math.max(0, t0 + cfg.jobMs - Date.now()));
      const onAbort = () => killAll('cancelled');
      req.signal?.addEventListener('abort', onAbort, { once: true });
      if (req.signal?.aborted) onAbort();

      const chunks: Buffer[] = [];
      let size = 0;
      const cap = this.limits.outputBytes + 256 * 1024;
      child.stdout?.on('data', (b: Buffer) => {
        size += b.length;
        if (size > cap) return killAll('output-cap');
        chunks.push(b);
      });
      let fail: { reason: Reason; detail?: string } | null = null;
      let done: { bytes: number; summary: Record<string, unknown> } | null = null;
      child.on('message', (m: DriverMessage) => {
        if (m.type === 'stage') req.onStage?.(m.stage);
        else if (m.type === 'fail') fail = { reason: m.reason, detail: m.detail };
        else if (m.type === 'done') done = { bytes: m.bytes, summary: m.summary };
      });
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        monitor.stop();
        clearTimeout(timer);
        req.signal?.removeEventListener('abort', onAbort);
        this.cleanup()
          .then(
            (c) => {
              if (c.killed || c.removed) this.o.log.log('cleanup', { job: req.id, killed: c.killed, removed: c.removed });
              if (c.clear === false) this.o.log.log('job-user-alive', { job: req.id });
              settle(c.clear !== false);
            },
            () => {
              // A clean-up that failed proves nothing: the job ends as not clean (its folder is kept), and the runner
              // fails closed, as when the in-uid kill proved nothing (R2.F-1), so the sweep never deletes as root
              // where a process of the job user may still be alive (R2.1-2).
              this.failClosed('kill-helper-failed');
              settle(false);
            },
          )
          // Never unhandled: a throw above ends the job as not clean.
          .catch(() => settle(false));
      };
      const settle = (clean: boolean) => {
        const summary: RunSummary = {
          ms: Date.now() - t0,
          peakJobBytes: monitor.peakJob,
          peakContainerBytes: monitor.peakContainer,
          monitorMaxGapMs: monitor.maxGapMs,
          monitorSamples: monitor.samples,
          driver: (done as { summary: Record<string, unknown> } | null)?.summary ?? null,
        };
        const no = (reason: Reason, detail?: string): RunOutcome => ({ ok: false, reason, message: messageFor(reason), summary, detail, clean });
        if (killed) return resolve(no(killed));
        const f = fail as { reason: Reason; detail?: string } | null;
        if (f) return resolve(no(f.reason, f.detail));
        const d = done as { bytes: number } | null;
        const output = Buffer.concat(chunks);
        if ((summary.driver as { verapdfCause?: unknown } | null)?.verapdfCause === 'could-not-start') this.o.log.log('verapdf-failed', { job: req.id, reason: 'could-not-start' });
        if (d && d.bytes === output.length) {
          if (!req.ci) return resolve({ ok: true, output, summary, clean });
          const e = engineOut as EngineOutcome | null;
          if (e?.ok) return resolve({ ok: true, output: e.output, summary, clean });
          return resolve(no(e ? e.reason : 'engine-failed', 'the engine did not answer'));
        }
        resolve(no('internal', 'the driver ended without its output'));
      };
      child.on('error', () => finish());
      // A CI check: the engine reads the capture once the driver (and with it veraPDF) has ended, still inside the
      // job's limits and under the hub's lock, as the job user (AC-66, D-132). Then the clean-up as for every job.
      const afterDriver = () => {
        const d = done as { bytes: number } | null;
        const eng = this.o.engine;
        if (!req.ci || killed || fail || !d || !eng) return finish();
        const payload = Buffer.concat(chunks);
        if (d.bytes !== payload.length) return finish();
        req.onStage?.('validating');
        const argv = engineArgv({ node: process.execPath, enginePath: eng.enginePath, coreDir: eng.coreDir, uid: cfg.jobUid, gid: cfg.jobGid, root: process.getuid?.() === 0 });
        runEngine(argv, req.ci.input, payload, (c) => (engine = c), this.o.spawnEngine).then(
          (e) => {
            engineOut = e;
            finish();
          },
          // An engine that could not start: no answer, so the job fails as 'engine-failed' (settle, below).
          () => finish(),
        );
      };
      child.on('close', () => afterDriver());
    });
  }
}
