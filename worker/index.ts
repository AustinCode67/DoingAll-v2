import { createApp } from './app';

const app = createApp();

export default {
  fetch: app.fetch,

  // Cron "17 */6 * * *". Phase 3 replaces this no-op with demo/session cleanup.
  async scheduled(controller) {
    console.log(JSON.stringify({ event: 'cron', cron: controller.cron, action: 'noop' }));
  },
} satisfies ExportedHandler<Env>;
