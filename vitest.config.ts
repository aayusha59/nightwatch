import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    maxWorkers: 4, // each bot test runs a whole Worker of its own
    projects: [
      { test: { name: 'unit', include: ['test/unit/*.test.ts'] } },
      { test: { name: 'bot', include: ['test/bot/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000 } },
      { test: { name: 'network', include: ['test/network/*.test.ts'], fileParallelism: false, testTimeout: 280_000, hookTimeout: 120_000 } },
    ],
  },
});
