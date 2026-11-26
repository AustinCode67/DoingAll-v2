// The second journey, for registered users, on the real API and the Neon dev branch:
// register -> create a workspace -> empty states -> settings -> invite a member by link ->
// the member joins and sees only what a MEMBER may do (UI and API agree) -> role change ->
// removal -> the owner logs out and straight back into the only workspace.
import { expect, ipHeaders, test } from './fixtures.ts';
import { E2E_PASSWORD, e2eEmail, expectNoSeriousA11yIssues, originHeader, trackSignedInUser } from './helpers.ts';

test('registered journey: workspace, invitation, member limits, role change, removal, log back in', async ({ page, browser }, testInfo) => {
  test.setTimeout(300_000);
  const unique = Date.now().toString(36);
  const ownerEmail = e2eEmail('reg-owner');
  const memberEmail = e2eEmail('reg-member');
  const workspaceName = `E2E Co ${unique}`;
  const renamed = `E2E Renamed ${unique}`;
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  const toast = (on: typeof page, text: string | RegExp) => expect(on.getByRole('status').filter({ hasText: text })).toBeVisible();

  // ---- Register and create a workspace ----------------------------------------------------
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Owner');
  await page.getByLabel('Email').fill(ownerEmail);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/app$/, { timeout: 30_000 });
  await trackSignedInUser(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Your workspaces' })).toBeVisible();
  await page.getByRole('button', { name: 'Create your first workspace' }).click();
  const create = page.getByRole('dialog', { name: 'Create a workspace' });
  await create.getByRole('button', { name: 'Create workspace' }).click(); // empty on purpose
  await expect(create.getByRole('alert')).toContainText('Enter a workspace name.');
  await expect(create.getByRole('alert')).toContainText('Choose an industry.');
  await expectNoSeriousA11yIssues(page, testInfo, 'create-workspace-with-errors');
  await create.getByLabel('Workspace name').fill(workspaceName);
  await create.getByLabel('Industry').selectOption('RETAIL');
  await create.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/app\/w\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const orgUrl = page.url();
  const orgId = orgUrl.split('/').pop()!;

  // ---- A new workspace is empty: every page says so and offers the next step --------------
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('No tasks yet.')).toBeVisible();
  await expectNoSeriousA11yIssues(page, testInfo, 'empty-dashboard');
  for (const [link, empty] of [['Customers', 'No customers yet'], ['Tasks', 'No tasks yet'], ['Workflows', 'No workflows yet'], ['Workflow runs', 'No runs yet']] as const) {
    await nav.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: empty })).toBeVisible();
  }
  await nav.getByRole('link', { name: 'Customers', exact: true }).click();
  await expectNoSeriousA11yIssues(page, testInfo, 'empty-customers');

  // ---- Settings: rename ------------------------------------------------------------------------
  await nav.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Workspace name').fill(renamed);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await toast(page, 'Settings saved.');
  await expect(page.getByTestId('workspace-name')).toHaveText(renamed);

  // ---- Invite a member by link ----------------------------------------------------------------
  await nav.getByRole('link', { name: 'Team', exact: true }).click();
  await page.getByRole('button', { name: 'Invite member' }).click();
  const invite = page.getByRole('dialog', { name: 'Invite a team member' });
  await invite.getByLabel('Their email address').fill('not an email');
  await invite.getByRole('button', { name: 'Create invitation link' }).click();
  await expect(invite.getByRole('alert')).toContainText('Enter a valid email address.');
  await invite.getByLabel('Their email address').fill(memberEmail);
  await invite.getByRole('button', { name: 'Create invitation link' }).click();
  const linkDialog = page.getByRole('dialog', { name: 'Invitation link' });
  const link = await linkDialog.getByLabel('Invitation link').inputValue();
  expect(link).toMatch(/\/join#token=[A-Za-z0-9_-]{43}$/);
  await linkDialog.getByRole('button', { name: 'Done' }).click();

  // ---- The member opens the link, registers and joins ------------------------------------
  const memberContext = await browser.newContext({ extraHTTPHeaders: ipHeaders() });
  const member = await memberContext.newPage();
  await member.goto(link);
  await member.getByRole('link', { name: 'Create an account' }).click();
  await member.getByLabel('Full name').fill('E2E Member');
  await member.getByLabel('Email').fill(memberEmail);
  await member.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await member.getByRole('button', { name: 'Create account' }).click();
  await expect(member).toHaveURL(/^http:\/\/[^/]+\/join$/, { timeout: 30_000 });
  await trackSignedInUser(member);
  await member.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(member).toHaveURL(new RegExp(`/app/w/${orgId}$`), { timeout: 30_000 });
  const memberNav = member.getByRole('navigation', { name: 'Workspace' });
  await expect(member.getByTestId('workspace-name')).toHaveText(renamed);

  // ---- Owner: two tasks, one assigned to the member ----------------------------------------
  const mine = `Assigned to member ${unique}`;
  const other = `Owner only ${unique}`;
  await nav.getByRole('link', { name: 'Tasks', exact: true }).click();
  for (const [title, assignee] of [[mine, 'E2E Member'], [other, '']] as const) {
    await page.getByRole('button', { name: 'Add task' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add a task' });
    await dialog.getByLabel('Title').fill(title);
    if (assignee) await dialog.getByLabel('Assigned to').selectOption({ label: assignee });
    await dialog.getByRole('button', { name: 'Add task' }).click();
    await toast(page, 'Task added.');
    await expect(dialog).toBeHidden();
  }
  await page.getByLabel('Assigned to').first().selectOption('unassigned');
  await expect(page.getByRole('row').filter({ hasText: other })).toHaveCount(1);
  await expect(page.getByRole('row').filter({ hasText: mine })).toHaveCount(0);

  // ---- What a MEMBER sees and may do (the server enforces the same rules) ---------------
  await expect(memberNav.getByRole('link', { name: 'AI Studio' })).toHaveCount(0);
  await expect(memberNav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  for (const name of ['Dashboard', 'Customers', 'Tasks', 'Workflows', 'Workflow runs', 'Team', 'Reports']) {
    await expect(memberNav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await memberNav.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(member.getByRole('heading', { level: 1, name: 'Customers' })).toBeVisible();
  await expect(member.getByRole('button', { name: 'Add customer' })).toHaveCount(0);
  await member.goto(`${orgUrl}/ai`);
  await expect(member.getByRole('heading', { name: 'AI Studio is for owners and admins' })).toBeVisible();
  await member.goto(`${orgUrl}/settings`);
  await expect(member.getByRole('heading', { name: 'Only owners and admins can change settings' })).toBeVisible();
  await member.goto(`${orgUrl}/team`);
  await expect(member.getByRole('button', { name: 'Invite member' })).toHaveCount(0);
  await expect(member.getByRole('row').filter({ hasText: 'E2E Owner' })).toContainText('Owner');
  await expect(member.getByLabel('Role of E2E Owner')).toHaveCount(0);
  const denied = await member.request.post(`/api/v1/organizations/${orgId}/customers`, { data: { name: 'Sneaky', status: 'LEAD' }, headers: originHeader(member) });
  expect(denied.status()).toBe(403);

  await member.goto(`${orgUrl}/tasks`);
  await expect(member.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(member.getByLabel(`Status of ${other}`)).toHaveCount(0); // not theirs: a plain badge, no control
  await expect(member.getByRole('row').filter({ hasText: other })).toContainText('To do');
  await member.getByLabel(`Status of ${mine}`).selectOption('DONE'); // theirs: allowed
  await toast(member, `Moved "${mine}" to Done.`);
  await expectNoSeriousA11yIssues(member, testInfo, 'member-tasks');

  // ---- Owner promotes the member; after a reload the member has the new powers ---------------
  await nav.getByRole('link', { name: 'Team', exact: true }).click();
  await page.getByLabel('Role of E2E Member').selectOption('ADMIN');
  await toast(page, 'E2E Member is now Admin.');
  await member.reload();
  await expect(member.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'AI Studio' })).toBeVisible();
  await expect(member.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Settings' })).toBeVisible();

  // ---- Owner removes the member: their task is unassigned, their access is gone ---------------
  await page.getByRole('button', { name: 'Remove E2E Member' }).click();
  await page.getByRole('dialog', { name: 'Remove this member?' }).getByRole('button', { name: 'Remove member' }).click();
  await toast(page, 'Member removed.');
  await expect(page.getByRole('row').filter({ hasText: 'E2E Member' })).toHaveCount(0);
  await member.goto(orgUrl);
  await expect(member.getByRole('heading', { level: 1, name: 'Workspace not found' })).toBeVisible();
  await memberContext.close();

  // ---- Log out, then log in: one workspace means straight into it ---------------------------------
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/login');
  await page.getByLabel('Email').fill(ownerEmail);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('main').getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(orgUrl, { timeout: 30_000 });
  await expect(page.getByTestId('workspace-name')).toHaveText(renamed);
});
