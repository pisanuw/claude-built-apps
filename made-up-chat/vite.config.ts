import { defineConfig, loadEnv, type Plugin } from 'vite';
import { emitHeaders, type BuiltFiles, type PolicyOptions } from './scripts/csp';

/** Writes `dist/_headers`, the page's Content-Security-Policy, from the built index.html (AC-25; AC-26 with free
 * replies switched on). */
function headersPlugin(opts: PolicyOptions): Plugin {
  return {
    name: 'made-up-chat-headers',
    enforce: 'post',
    generateBundle(_options, bundle) {
      emitHeaders(this, bundle as unknown as BuiltFiles, opts);
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  // The same switch the page reads (import.meta.env.VITE_FREE_REPLIES): the process environment or an env file.
  plugins: [headersPlugin({ free: loadEnv(mode, process.cwd(), 'VITE_').VITE_FREE_REPLIES === 'on' })],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
}));
