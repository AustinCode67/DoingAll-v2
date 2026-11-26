// The invitation flow end to end, against the real API and the Neon dev branch.
import { expect, ipHeaders, test } from './fixtures.ts';
import { E2E_PASSWORD, e2eEmail, expectNoSeriousA11yIssues, originHeader, stubWarm, trackSignedInUser, trackUser } from './helpers.ts';

test('join without a token explains the link is incomplete', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/join');
  await expect(page.getByText('This invitation link is incomplete.')).toBeVisible();
});

test('the invite token is moved out of the address bar; signed-out visitors are asked to log in', async ({ page }) => {
  await stubWarm(page);
  const token = 'A'.repeat(43);
  await page.goto(`/join#token=${token}`);
  await expect(page.getByRole('link', { name: 'Log in to accept' })).toHaveAttribute('href', '/login?next=/join');
  expect(page.url()).not.toContain('token');
  expect(await page.evaluate(() => sessionStorage.getItem('doingall.inviteToken'))).toBe(token);
});

test('owner invites by link; the invitee registers and accepts', async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const ownerEmail = e2eEmail('owner');
  const inviteeEmail = e2eEmail('invitee');

  // Owner: set up through the API (the workspace screens arrive in Phase 7).
  const owner = await (await browser.newContext({ extraHTTPHeaders: ipHeaders() })).newPage();
  await owner.goto('/');
  const headers = originHeader(owner);
  const reg = await owner.request.post('/api/v1/auth/register', { data: { fullName: 'E2E Owner', email: ownerEmail, password: E2E_PASSWORD }, headers });
  expect(reg.status()).toBe(201);
  trackUser(((await reg.json()) as { user: { id: string } }).user.id);
  const org = await owner.request.post('/api/v1/organizations', { data: { name: 'E2E Join Test Co', industry: 'RETAIL' }, headers });
  expect(org.status()).toBe(201);
  const { id: orgId } = (await org.json()) as { id: string };
  const inv = await owner.request.post(`/api/v1/organizations/${orgId}/invitations`, { data: { email: inviteeEmail, role: 'MEMBER' }, headers });
  expect(inv.status()).toBe(201);
  const { token } = (await inv.json()) as { token: string };
  await owner.close();

  // Invitee: opens the link signed out, creates an account, returns to /join and accepts.
  const context = await browser.newContext({ extraHTTPHeaders: ipHeaders() });
  const page = await context.newPage();
  await page.goto(`/join#token=${token}`);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(/\/register\?next=\/join$/);
  await page.getByLabel('Full name').fill('E2E Invitee');
  await page.getByLabel('Email').fill(inviteeEmail);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/^http:\/\/[^/]+\/join$/, { timeout: 30_000 }); // the path, not "?next=/join"
  await trackSignedInUser(page);
  await expect(page.getByText(`You are signed in as ${inviteeEmail}`)).toBeVisible();
  await expectNoSeriousA11yIssues(page, testInfo, 'join-signed-in');

  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/w/${orgId}$`), { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard');
  await expect(page.getByTestId('workspace-name')).toHaveText('E2E Join Test Co');
  expect(await page.evaluate(() => sessionStorage.getItem('doingall.inviteToken'))).toBeNull();
  await context.close();
});
