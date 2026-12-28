import { defineConfig, loadEnv } from 'vite';
import { withAbout } from './src/ui/about';
import { withStaticApp } from './src/ui/static';

export default defineConfig(({ mode }) => {
  // A build with the Supabase values has sign-in: the static header keeps the place of its buttons (AC-38).
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const signIn = Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY);
  return {
  base: './',
  plugins: [
    {
      name: 'tangle-static-pages',
      // AC-28: the start drawing is written into index.html by the build, with the page's own drawing code; AC-37: the
      // moves of "How it works" are drawn into about.html the same way; admin.html (AC-42) is drawn by its script
      transformIndexHtml: (html: string, ctx: { path: string }) =>
        ctx.path.endsWith('/about.html') ? withAbout(html) : ctx.path.endsWith('/admin.html') ? html : withStaticApp(html, signIn),
    },
  ],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
    // Three pages: the puzzle (index.html), How it works (about.html) and the admin panel (admin.html).
    rollupOptions: { input: { main: 'index.html', about: 'about.html', admin: 'admin.html' } },
  },
  };
});
