import { defineConfig } from 'vitest/config';

// Worker/API tests run in Node: the Hono app is called with app.request(),
// so the Cloudflare Vite plugin is deliberately not loaded here.
export default defineConfig({
  test: {
    include: ['tests/worker/**/*.test.ts'],
    environment: 'node',
  },
});
