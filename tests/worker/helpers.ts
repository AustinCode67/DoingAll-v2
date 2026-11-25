/** A local-development Env for app.request(). Later phases add database and binding fakes. */
export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    APP_ENV: 'development',
    APP_ORIGIN: 'http://localhost:5173',
    AI_MODEL: 'template-only',
    AI_DAILY_GLOBAL_NEURONS: '5000',
    AI_DAILY_USER_NEURONS: '300',
    AI_DAILY_DEMO_NEURONS: '150',
    DEMO_ACTIVE_CAP: '300',
    ...overrides,
  } as Env;
}
