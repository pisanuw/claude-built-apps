import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
  // The match worker loads the interpreter's glue with a dynamic import, which needs a module worker.
  worker: { format: 'es' },
});
