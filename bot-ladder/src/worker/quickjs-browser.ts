/**
 * The interpreter in the page's Web Worker: the pinned QuickJS build's `.wasm`,
 * served from the app's own origin (Vite copies it into the build), compiled
 * once a worker and given a capped memory for each bot (src/core/create-sandbox.ts).
 */
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import type { QuickJSFactory } from '../core/sandbox.ts';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { createSandbox } from '../core/create-sandbox.ts';
import { downloadInterpreter } from './run-match.ts';

let compiled: Promise<WebAssembly.Module> | null = null;

function compile(): Promise<WebAssembly.Module> {
  // A network failure, before the answer or during its body, has plain words, not the browser's (D-209, D-212).
  compiled ??= downloadInterpreter(wasmUrl);
  return compiled;
}

/** Resolves when the interpreter is downloaded and compiled (the worker then says 'ready'); rejects if it cannot be. */
export function interpreterReady(): Promise<unknown> {
  return compile();
}

export function quickjsForBrowser(): QuickJSFactory {
  return createSandbox({ variant, compiled: compile });
}

export const QUICKJS_WASM_URL = wasmUrl;
