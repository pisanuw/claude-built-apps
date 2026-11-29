import { defineConfig } from 'vitest/config';

// The image tests (test/image/*.image.ts): they capture with the hub's image
// in Docker, through heard-as-check-worker/test/image/harness.ts (SECCOMP,
// HUB_IMAGE). Not part of `npm test` or CI; run one file at a time, alone on
// the Docker host (knowledge/README.md, 2026-11-28).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/image/**/*.image.ts'],
    testTimeout: 600_000,
    hookTimeout: 600_000,
    fileParallelism: false,
  },
});
