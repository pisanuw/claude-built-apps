/**
 * The interpreter in the page's Web Worker: the pinned QuickJS build's `.wasm`,
 * served from the app's own origin (Vite copies it into the build), compiled
 * once a worker and given a capped memory for each bot (src/core/create-sandbox.ts).
 */
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import type { QuickJSFactory } from '../core/sandbox.ts';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { createSandbox } from '../core/create-sandbox.ts';
import { InterpreterDownloadError } from './run-match.ts';

let compiled: Promise<WebAssembly.Module> | null = null;

function compile(): Promise<WebAssembly.Module> {
  compiled ??= fetch(wasmUrl)
    .catch(() => {
      // fetch() rejects only when the network failed (an HTTP error is an answer): plain words, not the browser's.
      throw new InterpreterDownloadError();
    })
    .then(async (r) => {
      if (!r.ok) throw new Error(`The interpreter could not be loaded (HTTP ${r.status}).`);
      return WebAssembly.compile(await r.arrayBuffer());
    });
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
