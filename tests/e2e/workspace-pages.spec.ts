// Every workspace screen, signed in as a seeded owner: axe, one h1, landmarks, skip link, the five
// widths (no horizontal scroll, 44 px touch targets on phones, screenshots), and the mobile drawer.
import { expect, seeded as test, type Seed } from './fixtures.ts';
import { expectNoSeriousA11yIssues, IS_DEV_SERVER, smallTargets, waitForLoaded, WIDTHS } from './helpers.ts';

interface PageDef {
  name: string;
  path: (seed: Seed) => string;
  h1: string | ((seed: Seed) => string);
}

const PAGES: PageDef[] = [
  { name: 'picker', path: () => '/app', h1: 'Your workspaces' },
  { name: 'dashboard', path: (s) => `/app/w/${s.orgId}`, h1: 'Dashboard' },
  { name: 'customers', path: (s) => `/app/w/${s.orgId}/customers`, h1: 'Customers' },
  { name: 'tasks-list', path: (s) => `/app/w/${s.orgId}/tasks`, h1: 'Tasks' },
  { name: 'tasks-board', path: (s) => `/app/w/${s.orgId}/tasks?view=board`, h1: 'Tasks' },
  { name: 'workflows', path: (s) => `/app/w/${s.orgId}/workflows`, h1: 'Workflows' },
  { name: 'workflow-new', path: (s) => `/app/w/${s.orgId}/workflows/new`, h1: 'New workflow' },
  { name: 'workflow-active', path: (s) => `/app/w/${s.orgId}/workflows/${s.workflowId}`, h1: (s) => s.workflowName },
  { name: 'runs', path: (s) => `/app/w/${s.orgId}/runs`, h1: 'Workflow runs' },
  { name: 'run', path: (s) => `/app/w/${s.orgId}/runs/${s.runId}`, h1: (s) => s.workflowName },
  { name: 'ai-studio', path: (s) => `/app/w/${s.orgId}/ai`, h1: 'AI Studio' },
  { name: 'team', path: (s) => `/app/w/${s.orgId}/team`, h1: 'Team' },
  { name: 'reports', path: (s) => `/app/w/${s.orgId}/reports`, h1: 'Reports' },
  { name: 'settings', path: (s) => `/app/w/${s.orgId}/settings`, h1: 'Settings' },
];

const heading = (def: PageDef, seed: Seed) => (typeof def.h1 === 'function' ? def.h1(seed) : def.h1);
const SCREENSHOTS = `test-results/screenshots/workspace-${IS_DEV_SERVER ? 'dev' : 'preview'}`;

for (const def of PAGES) {
  test(`${def.name}: axe clean, one h1, landmarks, skip link`, async ({ page, seed }, testInfo) => {
    await page.goto(def.path(seed));
    await expect(page.getByRole('heading', { level: 1, name: heading(def, seed) })).toBeVisible();
    await waitForLoaded(page);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page).toHaveTitle(/ \| DoingAll$/);

    await expectNoSeriousA11yIssues(page, testInfo, def.name);

    await page.locator('body').focus();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  for (const width of WIDTHS) {
    test(`${def.name} at ${width}px: no horizontal scroll${width <= 390 ? ', 44px touch targets' : ''}`, async ({ page, seed }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(def.path(seed));
      await expect(page.getByRole('heading', { level: 1, name: heading(def, seed) })).toBeVisible();
      await waitForLoaded(page);

      const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(scrollWidth, 'page is wider than the viewport').toBeLessThanOrEqual(innerWidth);
      if (width <= 390) expect(await smallTargets(page)).toEqual([]);

      await page.screenshot({ path: `${SCREENSHOTS}/${def.name}-${width}.png`, fullPage: true });
    });
  }
}

test('mobile: the sidebar becomes a drawer with a focus trap, Escape and focus return', async ({ page, seed }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/app/w/${seed.orgId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeHidden(); // the sidebar is not on a phone

  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  const drawer = page.getByRole('dialog', { name: 'Menu' });
  await expect(drawer.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'AI Studio' })).toBeVisible(); // an owner sees everything
  await expectNoSeriousA11yIssues(page, testInfo, 'mobile-drawer-open');
  for (const key of [...Array(14).fill('Tab'), ...Array(14).fill('Shift+Tab')]) {
    await page.keyboard.press(key);
    expect(await drawer.evaluate((d) => d.contains(document.activeElement)), `focus left the drawer after ${key}`).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await drawer.getByRole('link', { name: 'Customers' }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(menu).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
});

test('signed-out visitors are sent to log in, with the page they wanted kept in ?next=', async ({ browser, seed }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } }); // explicitly signed out
  const page = await context.newPage();
  await page.goto(`/app/w/${seed.orgId}/customers`);
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fw%2F[0-9a-f-]{36}%2Fcustomers$/);
  await context.close();
});

test('a search that is still waiting to apply does not pull the user back after they navigate', async ({ page, seed }) => {
  await page.goto(`/app/w/${seed.orgId}/tasks`);
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await waitForLoaded(page);
  // The search box applies its text to the URL 300 ms after the last keystroke. Click away before that.
  await page.getByLabel('Search tasks').fill('quarterly');
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Workflow runs', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Workflow runs' })).toBeVisible();
  await page.waitForTimeout(800); // longer than the delay: the late update must not undo the navigation
  await expect(page).toHaveURL(/\/runs$/);
});
