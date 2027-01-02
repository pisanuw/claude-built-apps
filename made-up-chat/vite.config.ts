import { defineConfig, type Plugin } from 'vite';
import { emitHeaders, type BuiltFiles } from './scripts/csp';

/** Writes `dist/_headers`, the page's Content-Security-Policy, from the built index.html (AC-25). */
function headersPlugin(): Plugin {
  return {
    name: 'made-up-chat-headers',
    enforce: 'post',
    generateBundle(_options, bundle) {
      emitHeaders(this, bundle as unknown as BuiltFiles);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [headersPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
});
