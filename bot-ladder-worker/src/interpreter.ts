/**
 * The hub's interpreter (AC-90): the same pinned QuickJS build the page loads (the same exact version as
 * bot-ladder's package.json), its script and its `.wasm` read from the hub's own files, and every sandbox made
 * through `createSandbox` in src/core, which sets the WebAssembly memory's maximum. bot-ladder's
 * test/core-scan.test.ts lists this file as the hub's loader, beside the page's two.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { createSandbox, type QuickJSFactory } from '../../bot-ladder/src/core/index.ts';
import type { Interpreter } from '../../bot-ladder/src/core/create-sandbox.ts';

export const VARIANT = '@jitl/quickjs-wasmfile-release-sync';

let compiled: Promise<WebAssembly.Module> | null = null;

/** The build's script and its compiled `.wasm`, read once a thread. */
export function hubInterpreter(): Interpreter {
  return {
    variant: variant as unknown as Interpreter['variant'],
    compiled: () => (compiled ??= WebAssembly.compile(fs.readFileSync(createRequire(import.meta.url).resolve(`${VARIANT}/wasm`)))),
  };
}

/** The hub's factory of sandboxes: one capped QuickJS module for each bot. */
export function hubSandboxes(maxBytes?: number): QuickJSFactory {
  return createSandbox(hubInterpreter(), maxBytes);
}
