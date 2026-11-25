import { Hono } from 'hono';
import type { Customer, CustomerPage } from '../../shared/api';
import { CUSTOMER_STATUSES, customerSchema, type CustomerInput } from '../../shared/schemas/business';
import { enumParam, pagination, pathId, searchPattern, textOrNull } from '../lib/query';
import { CAPS, customerJson, limitReached, notFound } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import type { AppEnv } from '../types';

export const customerRoutes = new Hono<AppEnv>();

const LIST_SQL = `
WITH filtered AS (
  SELECT * FROM customers
  WHERE organization_id = $1
    AND ($2::text IS NULL OR status = $2)
    AND ($3::text IS NULL OR name ILIKE $3 OR email ILIKE $3 OR phone ILIKE $3)
)
SELECT
  (SELECT count(*)::int FROM filtered) AS total,
  coalesce((SELECT json_agg(${customerJson('p')} ORDER BY p.created_at DESC, p.id DESC)
            FROM (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5) p), '[]'::json) AS items,
  (SELECT json_build_object('LEAD', count(*) FILTER (WHERE status = 'LEAD'),
                            'ACTIVE', count(*) FILTER (WHERE status = 'ACTIVE'),
                            'INACTIVE', count(*) FILTER (WHERE status = 'INACTIVE'))
   FROM customers WHERE organization_id = $1) AS status_counts`;

customerRoutes.get('/', allow('read'), async (c) => {
  const { page, pageSize, limit, offset } = pagination(c);
  const [row] = await c.var.db.query<{ total: number; items: Customer[]; status_counts: CustomerPage['statusCounts'] }>(LIST_SQL, [
    c.get('org').id,
    enumParam(c, 'status', CUSTOMER_STATUSES),
    searchPattern(c),
    limit,
    offset,
  ]);
  return c.json<CustomerPage>({ items: row!.items, page, pageSize, total: row!.total, statusCounts: row!.status_counts });
});

customerRoutes.get('/:customerId', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ customer: Customer }>(
    `SELECT ${customerJson('c')} AS customer FROM customers c WHERE c.organization_id = $1 AND c.id = $2`,
    [c.get('org').id, pathId(c, 'customerId', 'Customer')],
  );
  if (!row) notFound('Customer');
  return c.json(row.customer);
});

const values = (input: CustomerInput) => [
  input.name,
  input.email ? input.email : null,
  textOrNull(input.phone),
  input.status,
  textOrNull(input.notes),
];

customerRoutes.post('/', allow('write'), async (c) => {
  const input = await parseBody(c, customerSchema);
  const [row] = await c.var.db.query<{ customer: Customer }>(
    `INSERT INTO customers (organization_id, name, email, phone, status, notes)
     SELECT $1, $2, $3, $4, $5, $6 WHERE (SELECT count(*) FROM customers WHERE organization_id = $1) < $7
     RETURNING ${customerJson('customers')} AS customer`,
    [c.get('org').id, ...values(input), CAPS.customersPerWorkspace],
  );
  if (!row) limitReached(`A workspace can have at most ${CAPS.customersPerWorkspace} customers.`);
  return c.json(row.customer, 201);
});

customerRoutes.put('/:customerId', allow('write'), async (c) => {
  const id = pathId(c, 'customerId', 'Customer');
  const input = await parseBody(c, customerSchema);
  const [row] = await c.var.db.query<{ customer: Customer }>(
    `UPDATE customers c SET name = $3, email = $4, phone = $5, status = $6, notes = $7
     WHERE c.organization_id = $1 AND c.id = $2 RETURNING ${customerJson('c')} AS customer`,
    [c.get('org').id, id, ...values(input)],
  );
  if (!row) notFound('Customer');
  return c.json(row.customer);
});

customerRoutes.delete('/:customerId', allow('write'), async (c) => {
  const rows = await c.var.db.query('DELETE FROM customers WHERE organization_id = $1 AND id = $2 RETURNING id', [
    c.get('org').id,
    pathId(c, 'customerId', 'Customer'),
  ]);
  if (rows.length === 0) notFound('Customer');
  return c.body(null, 204);
});
