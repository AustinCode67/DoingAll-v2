import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [
    react(),
    // Runs worker/index.ts inside workerd during `vite dev` and builds both halves.
    // remoteBindings stays off until Phase 5 so local dev never opens a session
    // with the Cloudflare account (no Workers AI calls, no neurons used).
    cloudflare({ remoteBindings: false }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
