/**
 * Makes one QuickJS module per bot, each with its own WebAssembly memory whose
 * maximum is rules.sandboxMemoryMaxBytes (src/core/sandbox.ts says why). The
 * compiled WebAssembly module is shared; only the memory and the instance are
 * new, which takes a few milliseconds. The memory counts the growths it
 * refuses, which the sandbox reads as out of memory (AC-12).
 */
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import { RULES } from '../core/rules.ts';
import type { BotModule, QuickJSFactory } from '../core/sandbox.ts';

/** The build's own initial memory (Emscripten's INITIAL_MEMORY, 16 MB), in 64 KB pages. */
export const INITIAL_PAGES = 256;

export function quickjsFactory(compiled: () => Promise<WebAssembly.Module>, maxBytes: number = RULES.sandboxMemoryMaxBytes): QuickJSFactory {
  const maximum = Math.max(INITIAL_PAGES, Math.floor(maxBytes / 65536));
  return async () => {
    const memory = new WebAssembly.Memory({ initial: INITIAL_PAGES, maximum });
    let refused = 0;
    // The interpreter grows its memory through this method; a growth past the maximum throws, and the interpreter's allocation fails.
    const grow = memory.grow.bind(memory);
    memory.grow = (pages: number) => {
      try {
        return grow(pages);
      } catch (e) {
        refused++;
        throw e;
      }
    };
    const mod: BotModule = await newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule: await compiled(), wasmMemory: memory }));
    mod.refusedGrowths = () => refused;
    return mod;
  };
}
