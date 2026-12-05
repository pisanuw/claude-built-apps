/**
 * The one place a QuickJS module is made (AC-90, CR-3): one module per bot, each with its own WebAssembly memory
 * whose maximum is rules.sandboxMemoryMaxBytes (src/core/sandbox.ts says why). The compiled WebAssembly module is
 * shared; only the memory and the instance are new, which takes a few milliseconds. The memory counts the growths it
 * refuses, which the sandbox reads as out of memory (AC-12).
 *
 * It takes the interpreter's build (the variant's script) and the loader of its compiled `.wasm` as arguments: the
 * page's come from src/worker/quickjs-browser.ts (fetched from the app's origin), the hub's from
 * bot-ladder-worker/ (read from its own files), and Node's tests' from src/worker/quickjs-node.ts. Both the page's
 * worker and the hub build every sandbox through it; test/core-scan.test.ts fails if other code makes a module.
 */
import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSSyncVariant } from 'quickjs-emscripten-core';
import { RULES } from './rules.ts';
import type { BotModule, QuickJSFactory } from './sandbox.ts';

/** The build's own initial memory (Emscripten's INITIAL_MEMORY, 16 MB), in 64 KB pages. */
export const INITIAL_PAGES = 256;

/**
 * Without the Promise intrinsic (D-24), a runtime in which an async function was made, or import() called, is not
 * freed cleanly: QuickJS's own check fails in JS_FreeRuntime and the module aborts. The sandbox's dispose() takes
 * the error, and the module and its memory are the sandbox's alone, so the match is not affected. The sandbox says
 * when the line is expected (a source that holds `async` or calls `import(`), and only then is it dropped; for any
 * other bot it would mean a handle the host forgot to free, so it stays (R1.F1-4 (4)).
 */
export const FREE_RUNTIME_ABORT = 'Assertion failed: list_empty(&rt->gc_obj_list)';
export function quietPrintErr(expected: boolean, ...args: unknown[]): void {
  const text = args.map(String).join(' ');
  if (expected && text.includes(FREE_RUNTIME_ABORT)) return;
  console.error(...args);
}

export interface Interpreter {
  /** The pinned QuickJS build's script (`@jitl/quickjs-wasmfile-release-sync`'s default export). */
  variant: QuickJSSyncVariant;
  /** Compiles the build's `.wasm` (once; the caller caches it). */
  compiled: () => Promise<WebAssembly.Module>;
}

export function createSandbox(interpreter: Interpreter, maxBytes: number = RULES.sandboxMemoryMaxBytes): QuickJSFactory {
  const { variant, compiled } = interpreter;
  // 64 KB pages (a shift, since src/core has no division).
  const maximum = Math.max(INITIAL_PAGES, maxBytes >>> 16);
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
    // printErr is an Emscripten Module setting: the library passes emscriptenModule on verbatim but its type does not list it.
    let expected = false;
    const emscriptenModule = { printErr: (...a: unknown[]) => quietPrintErr(expected, ...a) } as unknown as NonNullable<Parameters<typeof newVariant>[1]>['emscriptenModule'];
    const mod: BotModule = await newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmModule: await compiled(), wasmMemory: memory, emscriptenModule }));
    // The memory itself, so a test reads its maximum by growing it (R3a.1-6); the number in bytes beside it, without a
    // 32-bit shift (a maximum of 2 GB or more would be negative).
    mod.memory = memory;
    mod.memoryMaxBytes = maximum * 65536;
    mod.refusedGrowths = () => refused;
    mod.expectFreeAbort = () => {
      expected = true;
    };
    return mod;
  };
}
