import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    // No source maps on the live site (D-96): the source is public in the repository, and the maps were 1.9 MB.
    sourcemap: false,
    target: 'es2022',
  },
});
