import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    // Runs worker/index.ts inside workerd during `vite dev` and builds both halves.
    // Remote bindings (real Workers AI, uses neurons, needs `wrangler login`) are ONLY on in
    // `npm.cmd run dev:ai` (mode "ai"). Plain `npm.cmd run dev` stays offline, so AI routes
    // answer with the template fallback.
    cloudflare({ remoteBindings: mode === 'ai' }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
}));
