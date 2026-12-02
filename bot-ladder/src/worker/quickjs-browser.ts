/**
 * The interpreter in the page's Web Worker: the pinned QuickJS build's `.wasm`,
 * served from the app's own origin (Vite copies it into the build), compiled
 * once a worker and given a capped memory for each bot (quickjs-factory.ts).
 */
import wasmUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import type { QuickJSFactory } from '../core/sandbox.ts';
import { quickjsFactory } from './quickjs-factory.ts';

let compiled: Promise<WebAssembly.Module> | null = null;

function compile(): Promise<WebAssembly.Module> {
  compiled ??= fetch(wasmUrl).then(async (r) => {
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
  return quickjsFactory(compile);
}

export const QUICKJS_WASM_URL = wasmUrl;
