import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    rollupOptions: {
      // Two pages: the drawing toy, and the About page at /about.html.
      input: { main: 'index.html', about: 'about.html' },
    },
  },
});
