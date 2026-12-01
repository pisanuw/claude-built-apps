/**
 * Makes one QuickJS module per bot, each with its own WebAssembly memory whose
 * maximum is rules.sandboxMemoryMaxBytes (src/core/sandbox.ts says why). The
 * compiled WebAssembly module is shared; only the memory and the instance are
 * new, which takes a few milliseconds.
 */
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import { RULES } from '../core/rules.ts';
import type { QuickJSFactory } from '../core/sandbox.ts';

/** The build's own initial memory (Emscripten's INITIAL_MEMORY, 16 MB), in 64 KB pages. */
export const INITIAL_PAGES = 256;

export function quickjsFactory(compiled: () => Promise<WebAssembly.Module>, maxBytes: number = RULES.sandboxMemoryMaxBytes): QuickJSFactory {
  const maximum = Math.max(INITIAL_PAGES, Math.floor(maxBytes / 65536));
  return async () =>
    newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule: await compiled(), wasmMemory: new WebAssembly.Memory({ initial: INITIAL_PAGES, maximum }) }));
}
