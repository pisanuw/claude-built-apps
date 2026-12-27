import { defineConfig } from 'vite';
import { withStaticApp } from './src/ui/static';

export default defineConfig({
  base: './',
  // AC-28: the start drawing is written into index.html by the build, with the page's own drawing code
  plugins: [{ name: 'tangle-static-start', transformIndexHtml: (html) => withStaticApp(html) }],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
});
