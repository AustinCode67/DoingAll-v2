import { defineConfig } from 'vitest/config';

// Opt-in model evaluation with REAL Workers AI calls (uses neurons): npm.cmd run ai:eval
export default defineConfig({
  test: {
    include: ['tests/ai-eval/**/*.test.ts'],
    environment: 'node',
    testTimeout: 3_600_000,
    hookTimeout: 120_000,
  },
});
