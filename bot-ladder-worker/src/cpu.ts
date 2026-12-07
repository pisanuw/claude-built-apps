/**
 * The CPU time of one thread (CR-17, AC-46 (iii), D-92): Linux's `/proc/<pid>/task/<tid>/schedstat`, whose first field
 * is the time the thread has run on a CPU, in nanoseconds. At the hub's 0.5 CPU, Docker pauses the whole container
 * when a period's quota runs out, so a call's wall time holds waits its own work did not cause (D-73); its thread's
 * CPU time does not. One `pread` of a file opened once, under 1 microsecond (D-92).
 *
 * The match thread reads its own (`/proc/thread-self/schedstat`) around each call; the host reads the thread's
 * (`/proc/self/task/<tid>/schedstat`) at each poll, while the call runs. Both read the same counter, so the host's
 * reading minus the thread's at the call's start is the call's CPU time so far. Where the file cannot be read (not
 * Linux, or the thread has exited), a reading is null and the host falls back to the wall clock (limits.ts).
 */
import fs from 'node:fs';

export interface CpuReader {
  /** The thread's CPU time in ms, or null when it cannot be read (the thread has exited: ESRCH). */
  read(): number | null;
  close(): void;
}

/** The kernel's id of the calling thread, or -1 where /proc/thread-self is not there. */
export function threadId(): number {
  try {
    const tid = Number(fs.readlinkSync('/proc/thread-self').split('/').pop());
    return Number.isInteger(tid) && tid > 0 ? tid : -1;
  } catch {
    return -1;
  }
}

export function cpuReader(file: string): CpuReader | null {
  let fd: number;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  const buf = Buffer.alloc(64);
  let open = true;
  const reader: CpuReader = {
    read() {
      if (!open) return null;
      try {
        const n = fs.readSync(fd, buf, 0, buf.length, 0);
        const sp = buf.indexOf(32);
        const ns = Number(buf.toString('latin1', 0, sp >= 0 && sp < n ? sp : n));
        return Number.isFinite(ns) && n > 0 ? ns / 1e6 : null;
      } catch {
        return null;
      }
    },
    close() {
      if (!open) return;
      open = false;
      try {
        fs.closeSync(fd);
      } catch {
        // Closed already.
      }
    },
  };
  // A file that opens but gives no number (another layout) is no reader.
  if (reader.read() === null) {
    reader.close();
    return null;
  }
  return reader;
}

/**
 * A reader only if its counter has counted (R3b.F1-2, D-93): a thread or process that has run code has a CPU time
 * above 0, so a reading of 0 (a kernel that prints the file but does not count) is no clock. Closed otherwise.
 */
export function usable(r: CpuReader | null): CpuReader | null {
  if (r === null) return null;
  const v = r.read();
  if (v !== null && v > 0) return r;
  r.close();
  return null;
}
/** The calling thread's own CPU time. */
export const ownThreadCpu = (): CpuReader | null => cpuReader('/proc/thread-self/schedstat');
/** Another thread of this process, by its kernel id. */
export const threadCpu = (tid: number): CpuReader | null => cpuReader(`/proc/self/task/${tid}/schedstat`);
