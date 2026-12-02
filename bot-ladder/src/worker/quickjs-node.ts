/**
 * The interpreter for Node (tests, the spike, scripts): the same pinned QuickJS
 * build the page's worker loads, its `.wasm` read from node_modules.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { QuickJSFactory } from '../core/sandbox.ts';
import { quickjsFactory } from './quickjs-factory.ts';

let compiled: Promise<WebAssembly.Module> | null = null;

function compile(): Promise<WebAssembly.Module> {
  compiled ??= WebAssembly.compile(fs.readFileSync(createRequire(import.meta.url).resolve('@jitl/quickjs-wasmfile-release-sync/wasm')));
  return compiled;
}

export function quickjsForNode(maxBytes?: number): QuickJSFactory {
  return quickjsFactory(compile, maxBytes);
}
