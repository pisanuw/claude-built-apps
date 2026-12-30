import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // No Supabase env in tests, whatever the shell or a local .env holds: the
    // modules' defaults would otherwise reach the real sign-in service.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      // main.ts only mounts the app (and loads the signed-in layer), about.ts only loads the theme switch and the
      // styles, admin.ts only mounts the admin page, and hint.worker.ts only hands a request to answer() (the app, the
      // signed-in layer, the about page's content, the admin page and answer() are tested in test/; the entries run in
      // the Playwright steps).
      exclude: ['src/main.ts', 'src/about.ts', 'src/admin.ts', 'src/ui/hint.worker.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});
