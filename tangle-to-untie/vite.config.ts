import { defineConfig } from 'vite';
import { withAbout } from './src/ui/about';
import { withStaticApp } from './src/ui/static';

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'tangle-static-pages',
      // AC-28: the start drawing is written into index.html by the build, with the page's own drawing code; AC-37: the
      // moves of "How it works" are drawn into about.html the same way
      transformIndexHtml: (html, ctx) => (ctx.path.endsWith('/about.html') ? withAbout(html) : withStaticApp(html)),
    },
  ],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    // Two pages: the puzzle (index.html) and How it works (about.html).
    rollupOptions: { input: { main: 'index.html', about: 'about.html' } },
  },
});
