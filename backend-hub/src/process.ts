import { errorKind, errorPlace } from './guard.js';

/**
 * The hub's last line of defence. A promise that rejects with nobody to handle
 * it belongs to one request or one job of one mount; by default Node ends the
 * process on it, which drops every request and job in flight on every app the
 * hub serves. So the hub logs one line, with the error's kind and where it
 * was thrown (path:line:col, as the mount guard does; no message, URL or user
 * data), and goes on serving. An uncaught exception is left to Node's default:
 * the process ends and Render restarts it.
 */
export function onUnhandledRejection(log: (line: string) => void = (line) => console.error(line)): (reason: unknown) => void {
  return (reason) => {
    try {
      const place = errorPlace(reason);
      log(`backend-hub: a promise was rejected and nothing handled it (${errorKind(reason)}${place ? ` at ${place}` : ''}); the hub goes on serving`);
    } catch {
      /* a failed log line must not end the hub either */
    }
  };
}

export function keepServingOnRejection(
  proc: Pick<NodeJS.Process, 'on'> = process,
  log?: (line: string) => void,
): (reason: unknown) => void {
  const handler = onUnhandledRejection(log);
  proc.on('unhandledRejection', handler);
  return handler;
}

/** Runs the hub's start; when it fails the process exits with 1, so Render sees a failed start. */
export function startOrExit(
  main: () => Promise<void>,
  exit: (code: number) => void = (code) => process.exit(code),
  log: (line: string, e: unknown) => void = (line, e) => console.error(line, e),
): Promise<void> {
  return main().catch((e: unknown) => {
    // At start no request has been read yet, so the whole error is logged: it says what is missing.
    try {
      log('backend-hub: the hub did not start:', e);
    } finally {
      exit(1);
    }
  });
}
