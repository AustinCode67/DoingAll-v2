import { useState } from 'react';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import type { Customer, CustomerStatus } from '../../../../shared/api';
import { CUSTOMER_STATUSES, customerSchema } from '../../../../shared/schemas/business';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Badge, EmptyState } from '../../../components/ui/Display';
import type { FormError } from '../../../components/ui/ErrorSummary';
import { Field, Input, Select, Textarea } from '../../../components/ui/Field';
import { FormDialog, useDialogState } from '../../../components/ui/FormDialog';
import { Pagination } from '../../../components/ui/Pagination';
import { Table, type Column } from '../../../components/ui/Table';
import { useToast } from '../../../components/ui/Toast';
import { fieldError, issuesToErrors, serverErrors } from '../../../lib/form';
import { formatDateTime } from '../../../lib/format';
import { CUSTOMER_STATUS_LABEL, CUSTOMER_STATUS_TONE } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useCustomers, useDeleteCustomer, useSaveCustomer } from '../data';
import { FilterChips, SearchField, useUrlParams } from '../list-controls';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';

const PAGE_SIZE = 20;
const FIELDS = ['name', 'email', 'phone', 'status', 'notes'] as const;

function CustomerDialog({ open, customer, onClose }: { open: boolean; customer: Customer | null; onClose: () => void }) {
  const { orgId } = useWorkspaceCtx();
  const save = useSaveCustomer(orgId);
  const toast = useToast();
  const [values, setValues] = useState({
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    phone: customer?.phone ?? '',
    status: customer?.status ?? 'LEAD',
    notes: customer?.notes ?? '',
  });
  const [errors, setErrors] = useState<FormError[]>([]);
  const set = (field: keyof typeof values) => (event: { target: { value: string } }) => setValues((v) => ({ ...v, [field]: event.target.value }));

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={customer ? 'Edit customer' : 'Add a customer'}
      submitLabel={customer ? 'Save changes' : 'Add customer'}
      busy={save.isPending}
      errors={errors}
      onSubmit={() => {
        const parsed = customerSchema.safeParse(values);
        if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues, 'customer', FIELDS));
        setErrors([]);
        save.mutate(
          { id: customer?.id, input: parsed.data },
          {
            onSuccess: () => {
              toast(customer ? 'Customer updated.' : 'Customer added.', 'success');
              onClose();
            },
            onError: (err) => setErrors(serverErrors(err, 'customer', FIELDS)),
          },
        );
      }}
    >
      <Field id="customer-name" label="Name" required error={fieldError(errors, 'customer-name')}>
        {(props) => <Input {...props} value={values.name} maxLength={160} onChange={set('name')} autoComplete="off" />}
      </Field>
      <div className={shared.formGrid}>
        <Field id="customer-email" label="Email" error={fieldError(errors, 'customer-email')}>
          {(props) => <Input {...props} type="email" inputMode="email" value={values.email} onChange={set('email')} autoComplete="off" />}
        </Field>
        <Field id="customer-phone" label="Phone" error={fieldError(errors, 'customer-phone')}>
          {(props) => <Input {...props} type="tel" value={values.phone} maxLength={40} onChange={set('phone')} autoComplete="off" />}
        </Field>
      </div>
      <Field id="customer-status" label="Status" required error={fieldError(errors, 'customer-status')}>
        {(props) => (
          <Select {...props} value={values.status} onChange={set('status')}>
            {CUSTOMER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {CUSTOMER_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field id="customer-notes" label="Notes" error={fieldError(errors, 'customer-notes')}>
        {(props) => <Textarea {...props} rows={3} value={values.notes} maxLength={1000} onChange={set('notes')} />}
      </Field>
    </FormDialog>
  );
}

export function CustomersPage() {
  const { orgId, canWrite } = useWorkspaceCtx();
  const url = useUrlParams();
  const q = url.get('q');
  const status = url.get('status');
  const customers = useCustomers(orgId, { q, status, page: url.page, pageSize: PAGE_SIZE });
  const editor = useDialogState<Customer>();
  const remover = useDialogState<Customer>();
  const del = useDeleteCustomer(orgId);
  const toast = useToast();

  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Name', cell: (c) => <span className={shared.tableTitle}>{c.name}</span> },
    { key: 'status', header: 'Status', cell: (c) => <Badge tone={CUSTOMER_STATUS_TONE[c.status]}>{CUSTOMER_STATUS_LABEL[c.status]}</Badge> },
    { key: 'email', header: 'Email', cell: (c) => c.email ?? '—' },
    { key: 'phone', header: 'Phone', cell: (c) => c.phone ?? '—' },
    { key: 'updated', header: 'Updated', cell: (c) => formatDateTime(c.updatedAt) },
  ];
  if (canWrite) {
    columns.push({
      key: 'actions',
      header: 'Actions',
      cell: (c) => (
        <div className={shared.cellActions}>
          <Button variant="secondary" size="sm" icon={<Pencil size={16} aria-hidden="true" />} aria-label={`Edit ${c.name}`} onClick={() => editor.show(c)}>
            Edit
          </Button>
          <Button variant="secondary" size="sm" icon={<Trash2 size={16} aria-hidden="true" />} aria-label={`Delete ${c.name}`} onClick={() => remover.show(c)}>
            Delete
          </Button>
        </div>
      ),
    });
  }

  return (
    <div className={shared.page}>
      <PageHeader
        title="Customers"
        description="Leads and customers for this workspace."
        actions={
          canWrite ? (
            <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => editor.show()}>
              Add customer
            </Button>
          ) : null
        }
      />
      <div className={shared.toolbar}>
        <SearchField id="customer-search" label="Search customers" value={q} onSearch={(text) => url.set({ q: text })} />
      </div>
      <QueryBoundary query={customers} label="Loading customers…">
        {(data) => {
          const total = CUSTOMER_STATUSES.reduce((sum, s) => sum + data.statusCounts[s], 0);
          return (
            <>
              <FilterChips
                label="Filter by status"
                value={status}
                onChange={(value) => url.set({ status: value })}
                options={[{ value: '', label: 'All', count: total }, ...CUSTOMER_STATUSES.map((s: CustomerStatus) => ({ value: s, label: CUSTOMER_STATUS_LABEL[s], count: data.statusCounts[s] }))]}
              />
              <Table
                caption="Customers"
                captionHidden
                columns={columns}
                rows={data.items}
                rowKey={(c) => c.id}
                empty={
                  <EmptyState
                    titleAs="h2"
                    icon={<Users size={28} aria-hidden="true" />}
                    title={q || status ? 'No customers match' : 'No customers yet'}
                    action={
                      canWrite && !q && !status ? (
                        <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => editor.show()}>
                          Add your first customer
                        </Button>
                      ) : undefined
                    }
                  >
                    {q || status ? 'Try a different search or filter.' : 'Customers you add appear here.'}
                  </EmptyState>
                }
              />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page) => url.set({ page: String(page) })} label="Customer pages" />
            </>
          );
        }}
      </QueryBoundary>
      <CustomerDialog key={editor.id} open={editor.open} customer={editor.item} onClose={editor.hide} />
      <ConfirmDialog
        open={remover.open}
        title="Delete customer?"
        message={`Delete ${remover.item?.name ?? 'this customer'}? This cannot be undone.`}
        confirmLabel="Delete customer"
        danger
        onCancel={remover.hide}
        onConfirm={async () => {
          try {
            await del.mutateAsync(remover.item!.id);
            toast('Customer deleted.', 'success');
          } catch (err) {
            toast(serverErrors(err, 'customer', FIELDS)[0]!.message, 'error');
          }
          remover.hide();
        }}
      />
    </div>
  );
}
