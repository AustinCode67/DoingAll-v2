import { defineConfig } from 'vitest/config';

// Worker/API tests run in Node: the Hono app is called with app.request(),
// so the Cloudflare Vite plugin is deliberately not loaded here. tests/app holds unit tests for
// the pure logic of the React app (forms, formatting, URL helpers); components are covered by E2E.
export default defineConfig({
  test: {
    include: ['tests/worker/**/*.test.ts', 'tests/app/**/*.test.ts'],
    environment: 'node',
    // Each test file starts its own in-memory PGlite (~2 s) and runs the migrations.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
