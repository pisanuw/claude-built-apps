import { defineConfig } from 'vitest/config';

// The image tests (npm run test:image): they need a Docker daemon and the hub's image (test/image/harness.ts).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/image/**/*.test.ts'],
    testTimeout: 900_000,
    fileParallelism: false,
  },
});
