import { createApp } from './app';
import { runCleanup } from './cron';
import { neonDbFactory } from './middleware/db';

const app = createApp();

export default {
  fetch: app.fetch,

  // Cron "17 */6 * * *": remove expired demo workspaces/users and expired sessions.
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runCleanup(neonDbFactory(env)));
  },
} satisfies ExportedHandler<Env>;
