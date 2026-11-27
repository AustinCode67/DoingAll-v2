// Public URLs used by the landing page and footer.
export const SITE_URL = 'https://doingall.austinyap0321.workers.dev';
export const PORTFOLIO_URL = 'https://austin-zachary-portfolio-v2.netlify.app';

/**
 * Repository links stay hidden (null) until Austin approves showing them.
 * v1 (Spring Boot + FastAPI): hidden on purpose. Its repository is private, and the v1 demo is
 * not linked anywhere either (decision of 2026-11-28; tests/e2e/landing.spec.ts checks it).
 * v2: the public repository (published 2026-11). It is shown in the footer as "v2 source".
 */
export const V1_REPO_URL: string | null = null;
export const V2_REPO_URL: string | null = 'https://github.com/AustinCode67/DoingAll-v2';
