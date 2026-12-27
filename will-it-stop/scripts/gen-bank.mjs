#!/usr/bin/env node
/**
 * Writes src/data/bank.json from a fixed seed (SPEC AC-23): the 15 hand-written puzzles of milestone 1
 * (src/gen/bank-hand.json) and generated ones, 60 per tier. The generator is src/gen/bank-gen.ts, bundled here with
 * esbuild (a dependency of Vite), so the script needs nothing beyond `npm ci`.
 *
 *   node scripts/gen-bank.mjs           write src/data/bank.json
 *   node scripts/gen-bank.mjs --check   generate, and fail unless the result is byte for byte the committed file
 *   node scripts/gen-bank.mjs --lock    add the bank's new ids to src/data/bank.lock.json (AC-24); fails, changing
 *                                       nothing, when a locked id changed or is no longer in the bank
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bankPath = join(root, 'src/data/bank.json');
const lockPath = join(root, 'src/data/bank.lock.json');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const bundled = await build({
  stdin: {
    contents: "export * from './src/gen/bank-gen.ts'; export { default as hand } from './src/gen/bank-hand.json';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
});
const gen = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const mode = process.argv[2] ?? '';
if (mode === '--lock') {
  const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const next = gen.extendLock(lock, bank, sha256);
  if ('problems' in next) {
    console.error(next.problems.join('\n'));
    process.exit(1);
  }
  writeFileSync(lockPath, gen.lockFileText(next.lock));
  console.log(`bank.lock.json: ${Object.keys(next.lock).length} ids (${Object.keys(next.lock).length - Object.keys(lock).length} added)`);
} else {
  const started = Date.now();
  const text = gen.bankText(gen.generateBank(gen.hand, gen.BANK_SEED));
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (mode === '--check') {
    if (text !== readFileSync(bankPath, 'utf8')) {
      console.error(`src/data/bank.json is not what the generator writes (seed ${gen.BANK_SEED}); run node scripts/gen-bank.mjs`);
      process.exit(1);
    }
    console.log(`src/data/bank.json matches the generator (${seconds} s)`);
  } else {
    writeFileSync(bankPath, text);
    console.log(`src/data/bank.json written (${seconds} s)`);
  }
}
