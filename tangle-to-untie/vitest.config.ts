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
      // main.ts only mounts the app, about.ts only loads the theme switch and the styles, and hint.worker.ts only hands
      // a request to answer() (the app, the about page's content and answer() are tested in test/).
      exclude: ['src/main.ts', 'src/about.ts', 'src/ui/hint.worker.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});
