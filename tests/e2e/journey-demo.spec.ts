// The demo journey from the brief, on the real API and the Neon dev branch:
// demo start -> customer -> task -> move status -> build a workflow with an AI suggestion (the
// rule-based template, because plain `npm run dev` has no AI) -> save -> activate -> launch ->
// check run progress -> invite link -> logout. axe runs on every screen along the way.
import { expect, test } from './fixtures.ts';
import { expectNoSeriousA11yIssues, trackSignedInUser } from './helpers.ts';

test('demo journey: customer, task, AI-drafted workflow, launch, run progress, invite link, logout', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const unique = Date.now().toString(36);
  const customerName = `E2E Customer ${unique}`;
  const taskTitle = `E2E task ${unique}`;
  const workflowName = `E2E workflow ${unique}`;
  const firstStep = `E2E kickoff ${unique}`;
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  const toast = (text: string | RegExp) => expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();
  const goTo = async (link: string, heading: string) => {
    await nav.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.locator('#main')).toBeFocused(); // focus moves to the page content after navigating
    await expect(page.getByRole('status').filter({ hasText: /^Loading/ })).toHaveCount(0);
  };

  // ---- Demo start ------------------------------------------------------------------------
  await page.goto('/');
  await page.getByRole('main').getByRole('button', { name: 'Try the live demo' }).click();
  await expect(page).toHaveURL(/\/app\/w\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const workspaceUrl = page.url();
  expect((await trackSignedInUser(page)).isDemo).toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  // The workspace is private: it asks search engines not to index it (public pages do not).
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByTestId('kpi')).toHaveCount(6);
  await expect(page.getByRole('region', { name: 'Demo notice' })).toContainText('resets automatically within 24 hours');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.getByText('Tasks by status')).toBeVisible();
  await expectNoSeriousA11yIssues(page, testInfo, 'demo-dashboard');

  // ---- Customer: validation, create, edit, delete ----------------------------------------
  await goTo('Customers', 'Customers');
  await page.getByRole('button', { name: 'Add customer' }).click();
  const customerDialog = page.getByRole('dialog', { name: 'Add a customer' });
  await customerDialog.getByRole('button', { name: 'Add customer' }).click(); // empty on purpose
  await expect(customerDialog.getByRole('alert')).toContainText('Enter a name.');
  await expectNoSeriousA11yIssues(page, testInfo, 'customer-dialog-with-error');
  await customerDialog.getByLabel('Name').fill(customerName);
  await customerDialog.getByLabel('Email').fill(`customer-${unique}@example.test`);
  await customerDialog.getByLabel('Status').selectOption('ACTIVE');
  await customerDialog.getByRole('button', { name: 'Add customer' }).click();
  await expect(customerDialog).toBeHidden();
  await toast('Customer added.');
  await page.getByLabel('Search customers').fill(unique);
  const customerRow = page.getByRole('row').filter({ hasText: customerName });
  await expect(customerRow).toHaveCount(1);
  await expect(customerRow).toContainText('Active');
  await expectNoSeriousA11yIssues(page, testInfo, 'customers');

  await page.getByRole('button', { name: `Edit ${customerName}` }).click();
  const editDialog = page.getByRole('dialog', { name: 'Edit customer' });
  await editDialog.getByLabel('Status').selectOption('INACTIVE');
  await editDialog.getByRole('button', { name: 'Save changes' }).click();
  await toast('Customer updated.');
  await expect(customerRow).toContainText('Inactive');

  await page.getByRole('button', { name: `Delete ${customerName}` }).click();
  await page.getByRole('dialog', { name: 'Delete customer?' }).getByRole('button', { name: 'Delete customer' }).click();
  await toast('Customer deleted.');
  await expect(page.getByRole('row').filter({ hasText: customerName })).toHaveCount(0);

  // ---- Task: create, move status in the list, move in the board ---------------------------
  await goTo('Tasks', 'Tasks');
  await page.getByRole('button', { name: 'Add task' }).click();
  const taskDialog = page.getByRole('dialog', { name: 'Add a task' });
  await taskDialog.getByLabel('Title').fill(taskTitle);
  await taskDialog.getByLabel('Priority').selectOption('URGENT');
  await taskDialog.getByLabel('Due date').fill('2099-12-31');
  await taskDialog.getByRole('button', { name: 'Add task' }).click();
  await toast('Task added.');
  await page.getByLabel('Search tasks').fill(unique);
  await expect(page.getByRole('row').filter({ hasText: taskTitle })).toHaveCount(1);
  await expectNoSeriousA11yIssues(page, testInfo, 'tasks-list');

  await page.getByLabel(`Status of ${taskTitle}`).selectOption('IN_PROGRESS');
  await toast(`Moved "${taskTitle}" to In progress.`);
  await expect(page.getByLabel(`Status of ${taskTitle}`)).toBeFocused(); // focus returns after the move

  await page.getByRole('button', { name: 'Board view' }).click();
  const inProgress = page.getByRole('region', { name: /^In progress/ });
  await expect(inProgress).toContainText(taskTitle);
  await expect(page.getByRole('region', { name: /^In progress/ })).toContainText('(1)');
  await expectNoSeriousA11yIssues(page, testInfo, 'tasks-board');
  await inProgress.getByLabel(`Status of ${taskTitle}`).selectOption('DONE');
  await expect(page.getByRole('region', { name: /^Done/ })).toContainText(taskTitle);
  await expect(page.getByRole('region', { name: /^In progress/ })).not.toContainText(taskTitle);

  // ---- AI Studio: suggest -> analyze -> refine -> edit -> save ----------------------------
  await goTo('AI Studio', 'AI Studio');
  await expect(page.getByTestId('ai-usage')).toBeVisible();
  await page.getByLabel('What should the workflow achieve?').fill('Onboard a new retail customer from first enquiry to first order');
  await page.getByRole('button', { name: 'Suggest a workflow' }).click();
  const draftHeading = page.getByRole('heading', { name: '2. Review and edit the draft' });
  await expect(draftHeading).toBeFocused({ timeout: 30_000 });
  // Plain `npm run dev` runs offline: the answer must be labelled honestly as rule-based.
  await expect(page.getByTestId('ai-source').first()).toContainText('Rule-based');
  await expect(page.getByTestId('ai-source').first()).not.toContainText('AI-generated');
  const steps = page.getByRole('group', { name: /^Step \d+$/ });
  const stepCount = await steps.count();
  expect(stepCount).toBeGreaterThanOrEqual(3);

  await page.getByRole('button', { name: 'Analyze draft' }).click();
  await expect(page.getByRole('heading', { name: 'Review of the draft' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('ai-source')).toHaveCount(2);

  await page.getByLabel('Ask for a change').fill('Add a review step after step 2');
  await page.getByRole('button', { name: 'Refine draft' }).click();
  await expect(draftHeading).toBeFocused({ timeout: 30_000 });
  expect(await steps.count()).toBeGreaterThanOrEqual(stepCount);

  await page.getByLabel('Workflow name').fill(workflowName);
  await steps.first().getByLabel('Title').fill(firstStep);
  await expectNoSeriousA11yIssues(page, testInfo, 'ai-studio-draft');
  await page.getByRole('button', { name: 'Save as a draft workflow' }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: workflowName })).toBeVisible();
  await expect(page.getByLabel('Workflow name')).toHaveValue(workflowName);
  await expectNoSeriousA11yIssues(page, testInfo, 'workflow-draft');

  // ---- Activate and launch ------------------------------------------------------------------
  await page.getByRole('button', { name: 'Activate', exact: true }).click();
  await page.getByRole('dialog', { name: 'Activate this workflow?' }).getByRole('button', { name: 'Activate workflow' }).click();
  await toast('Workflow activated.');
  await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeVisible();
  await expect(page.getByLabel('Workflow name')).toHaveCount(0); // active workflows are read-only
  await page.getByRole('button', { name: 'Launch', exact: true }).click();
  await page.getByRole('dialog', { name: `Launch "${workflowName}"?` }).getByRole('button', { name: 'Launch workflow' }).click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1, name: workflowName })).toBeVisible();
  const progress = page.getByText(/^0 of \d+ tasks? done \(0%\)$/);
  await expect(progress).toBeVisible();
  const total = Number(/of (\d+) task/.exec((await progress.textContent()) ?? '')?.[1]);
  expect(total).toBeGreaterThanOrEqual(stepCount);
  await expectNoSeriousA11yIssues(page, testInfo, 'run-detail');

  // ---- Run progress follows the task: finish the first step's task ------------------------
  await goTo('Tasks', 'Tasks');
  await page.getByLabel('Search tasks').fill(firstStep);
  await page.getByLabel(`Status of ${firstStep}`).selectOption('DONE');
  await toast(`Moved "${firstStep}" to Done.`);
  await goTo('Workflow runs', 'Workflow runs');
  await page.getByRole('link', { name: workflowName }).first().click();
  await expect(page.getByText(new RegExp(`^1 of ${total} tasks? done`))).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: firstStep })).toContainText('Done');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(workflowName);

  // ---- Team: invitation link, shown once ------------------------------------------------------
  await goTo('Team', 'Team');
  await page.getByRole('button', { name: 'Invite member' }).click();
  const inviteDialog = page.getByRole('dialog', { name: 'Invite a team member' });
  await inviteDialog.getByLabel('Their email address').fill(`teammate-${unique}@example.test`);
  await inviteDialog.getByRole('button', { name: 'Create invitation link' }).click();
  const linkDialog = page.getByRole('dialog', { name: 'Invitation link' });
  await expect(linkDialog.getByLabel('Invitation link')).toHaveValue(/\/join#token=[A-Za-z0-9_-]{43}$/);
  await expect(linkDialog).toContainText('shown only once');
  await expectNoSeriousA11yIssues(page, testInfo, 'invitation-link-dialog');
  await linkDialog.getByRole('button', { name: 'Done' }).click();
  await expect(linkDialog).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: `teammate-${unique}@example.test` })).toContainText('Pending');
  await expectNoSeriousA11yIssues(page, testInfo, 'team');

  // ---- Reports and settings ---------------------------------------------------------------
  await goTo('Reports', 'Reports');
  await expect(page.getByTestId('metric-tasksTotal')).toHaveText(/^\d+$/);
  await expect(page.getByTestId('metric-workflowRunsTotal')).not.toHaveText('0');
  await expectNoSeriousA11yIssues(page, testInfo, 'reports');
  await goTo('Settings', 'Settings');
  await page.getByLabel('Description').fill(`Edited by the end-to-end test ${unique}.`);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await toast('Settings saved.');
  await expectNoSeriousA11yIssues(page, testInfo, 'settings');

  // ---- Reset the demo, then log out --------------------------------------------------------
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await page.getByRole('dialog', { name: 'Reset the demo workspace?' }).getByRole('button', { name: 'Reset demo' }).click();
  await toast('The demo has been reset.');
  await expect(page).toHaveURL(/\/app\/w\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(workspaceUrl); // reset makes a fresh workspace

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp$/);
});
