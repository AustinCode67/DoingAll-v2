import { defineConfig } from 'vitest/config';

// Opt-in integration tests against the real Neon dev branch (npm.cmd run test:neon).
export default defineConfig({
  test: {
    include: ['tests/neon/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
