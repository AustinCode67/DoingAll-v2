// Customers and tasks: search, filters, pagination and validation details.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, Customer, CustomerPage, Task, TaskPage } from '../../../shared/api';
import { createTestApp, type TestApp } from '../support/test-app';
import { createWorld, type World } from '../support/world';

let t: TestApp;
let w: World;
beforeAll(async () => {
  t = await createTestApp();
  w = await createWorld(t);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

const get = async <T>(path: string) => (await (await w.owner.client.request(path)).json()) as T;

describe('customers', () => {
  it('creates with normalized email and blank fields stored as null', async () => {
    const res = await w.admin.client.post(`${w.base}/customers`, { name: '  Lim & Co  ', email: ' Hello@Example.COM ', phone: '', status: 'ACTIVE', notes: '   ' });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: 'Lim & Co', email: 'hello@example.com', phone: null, notes: null, status: 'ACTIVE' });
  });

  it('searches name/email/phone (wildcards are literal), filters by status and paginates', async () => {
    for (const name of ['Search Alpha', 'Search Beta', 'Search Gamma', '100% Real']) {
      await w.owner.client.post(`${w.base}/customers`, { name, status: name.includes('Beta') ? 'INACTIVE' : 'LEAD' });
    }
    const page1 = await get<CustomerPage>(`${w.base}/customers?q=search&pageSize=2&page=1`);
    expect(page1).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(page1.items).toHaveLength(2);
    const page2 = await get<CustomerPage>(`${w.base}/customers?q=search&pageSize=2&page=2`);
    expect(page2.items).toHaveLength(1);
    expect(new Set([...page1.items, ...page2.items].map((c) => c.name)).size).toBe(3);

    expect((await get<CustomerPage>(`${w.base}/customers?q=search&status=INACTIVE`)).items.map((c) => c.name)).toEqual(['Search Beta']);
    // "%" is matched literally, not as "anything".
    expect((await get<CustomerPage>(`${w.base}/customers?q=${encodeURIComponent('100%')}`)).items.map((c) => c.name)).toEqual(['100% Real']);
    expect((await get<CustomerPage>(`${w.base}/customers?q=${encodeURIComponent('%')}`)).total).toBe(1);
    expect(page1.statusCounts.LEAD).toBeGreaterThanOrEqual(3);
  });

  it('caps the page size at 100 and explains bad parameters', async () => {
    const res = await w.owner.client.request(`${w.base}/customers?pageSize=101`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ApiErrorBody).error.details).toEqual([{ path: 'pageSize', message: 'Must be between 1 and 100.' }]);
    expect((await get<CustomerPage>(`${w.base}/customers`)).pageSize).toBe(25);
  });

  it('updates and deletes', async () => {
    const created = (await (await w.owner.client.post(`${w.base}/customers`, { name: 'Temp', status: 'LEAD' })).json()) as Customer;
    const updated = await w.owner.client.request(`${w.base}/customers/${created.id}`, { method: 'PUT', json: { name: 'Temp 2', status: 'ACTIVE', email: '' } });
    expect(await updated.json()).toMatchObject({ name: 'Temp 2', status: 'ACTIVE', email: null });
    expect((await w.owner.client.request(`${w.base}/customers/${created.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await w.owner.client.request(`${w.base}/customers/${created.id}`)).status).toBe(404);
  });
});

describe('tasks', () => {
  it('filters by overdue, mine, unassigned and priority; computes isOverdue', async () => {
    const mine = await w.make.task({ assignedTo: w.owner.id, dueDate: '2020-01-01', priority: 'URGENT' });
    const doneOld = await w.make.task({ assignedTo: w.owner.id, dueDate: '2020-01-01', status: 'DONE' });
    const unassigned = await w.make.task({ dueDate: '2999-01-01' });

    const overdue = await get<TaskPage>(`${w.base}/tasks?overdue=true&pageSize=100`);
    const overdueIds = overdue.items.map((x) => x.id);
    expect(overdueIds).toContain(mine);
    expect(overdueIds).not.toContain(doneOld); // done tasks are never overdue
    expect(overdue.items.find((x) => x.id === mine)?.isOverdue).toBe(true);

    const mineIds = (await get<TaskPage>(`${w.base}/tasks?assignee=me&pageSize=100`)).items.map((x) => x.id);
    expect(mineIds).toEqual(expect.arrayContaining([mine, doneOld]));
    expect(mineIds).not.toContain(unassigned);

    const none = (await get<TaskPage>(`${w.base}/tasks?assignee=unassigned&pageSize=100`)).items;
    expect(none.every((x) => x.assignee === null)).toBe(true);
    expect(none.map((x) => x.id)).toContain(unassigned);

    const urgent = (await get<TaskPage>(`${w.base}/tasks?priority=URGENT&pageSize=100`)).items;
    expect(urgent.every((x) => x.priority === 'URGENT')).toBe(true);
  });

  it('sorts by due date with undated tasks last', async () => {
    const items = (await get<TaskPage>(`${w.base}/tasks?sort=due&pageSize=100`)).items;
    const dates = items.map((x) => x.dueDate);
    const firstNull = dates.indexOf(null);
    const cut = firstNull === -1 ? dates.length : firstNull;
    const dated = dates.slice(0, cut);
    expect(dated.length).toBeGreaterThan(1); // the earlier tests created dated tasks
    expect([...dated].sort()).toEqual(dated); // ascending
    expect(dates.slice(cut).every((d) => d === null)).toBe(true); // undated ones only at the end
  });

  it('rejects an assignee from outside the workspace with a field error', async () => {
    const res = await w.owner.client.post(`${w.base}/tasks`, { title: 'X', status: 'TODO', priority: 'LOW', assignedTo: w.outsider.id });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ApiErrorBody).error.details).toEqual([{ path: 'assignedTo', message: 'Choose a member of this workspace.' }]);
  });

  it('sets completedAt when a task is moved to DONE and clears it when reopened', async () => {
    const task = (await (await w.owner.client.post(`${w.base}/tasks`, { title: 'Board card', status: 'TODO', priority: 'MEDIUM' })).json()) as Task;
    const done = (await (await w.owner.client.request(`${w.base}/tasks/${task.id}/status`, { method: 'PATCH', json: { status: 'DONE' } })).json()) as Task;
    expect(done.completedAt).not.toBeNull();
    const reopened = (await (await w.owner.client.request(`${w.base}/tasks/${task.id}/status`, { method: 'PATCH', json: { status: 'TODO' } })).json()) as Task;
    expect(reopened.completedAt).toBeNull();
  });
});
