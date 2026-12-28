/**
 * A copy of the build with D-77's switch flipped (`DELETE_ACCOUNT_WORKS = true` in src/release.ts), for the browser
 * steps of the state the release after the platform's redeploy ships (e2e/m6-flipped.spec.ts; R6.1-4). Built by the
 * "stand-in" project's server into `dist-flipped`, with the same production values; nothing deploys it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import base from '../vite.config';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RELEASE = path.join(ROOT, 'src/release.ts');

const flip: Plugin = {
  name: 'flip-delete-account-works',
  enforce: 'pre',
  transform(code, id) {
    if (path.resolve(id) !== RELEASE) return null;
    const out = code.replace('export const DELETE_ACCOUNT_WORKS = false;', 'export const DELETE_ACCOUNT_WORKS = true;');
    // Already flipped in the source: the copy is the shipped build.
    if (out === code && code.includes('DELETE_ACCOUNT_WORKS = true;')) return null;
    if (out === code) throw new Error('flipped build: DELETE_ACCOUNT_WORKS = false not found in src/release.ts');
    return { code: out, map: null };
  },
};

export default mergeConfig(base, defineConfig({ root: ROOT, plugins: [flip], build: { outDir: 'dist-flipped', emptyOutDir: true } }));
