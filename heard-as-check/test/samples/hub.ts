/**
 * The worker's image-test harness (heard-as-check-worker/test/image/harness.ts:
 * the hub's image at 0.5 CPU and 512 MB, with a stand-in for Supabase), loaded
 * by its path at run time. It is read, never changed, and typed here by the
 * little this package uses, so this package's type check does not compile
 * the worker's test files under the page's settings.
 */
export interface ImageHub {
  run(pdf: Buffer): Promise<{ job: { status: string; failure: unknown }; result: Record<string, unknown> | null }>;
  stop(): Promise<void>;
  /** Runs a command in the hub's container (as `user`, else the image's user) and returns its output. */
  exec(argv: string[], user?: string): string;
}

export interface Harness {
  Hub: { start(opts?: Record<string, unknown>): Promise<ImageHub> };
  fixture(name: string): Buffer;
}

const HARNESS = new URL('../../../heard-as-check-worker/test/image/harness.ts', import.meta.url).href;

export async function harness(): Promise<Harness> {
  return (await import(/* @vite-ignore */ HARNESS)) as Harness;
}
