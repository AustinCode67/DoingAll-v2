// DEV ONLY (/__components): every UI component on one page, so axe and the keyboard tests
// can check them. Not included in production builds (see src/app/lazy.ts).
import { useState } from 'react';
import { Inbox, Plus, Trash2 } from 'lucide-react';
import { Button, ButtonLink, IconButton } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Badge, Card, EmptyState, SkeletonLines } from '../../components/ui/Display';
import { ErrorSummary } from '../../components/ui/ErrorSummary';
import { Field, Input, PasswordInput, Select, Textarea } from '../../components/ui/Field';
import { Pagination } from '../../components/ui/Pagination';
import { Table, type Column } from '../../components/ui/Table';
import { Tabs } from '../../components/ui/Tabs';
import { useToast } from '../../components/ui/Toast';
import styles from './ComponentGallery.module.css';

interface Row {
  id: string;
  name: string;
  status: string;
  owner: string;
  value: string;
}

const ROWS: Row[] = [
  { id: '1', name: 'Harbour Coffee Co.', status: 'Active', owner: 'Mei Lin', value: 'RM 12,400' },
  { id: '2', name: 'Lumen Studio', status: 'Lead', owner: 'Arjun', value: 'RM 3,150' },
  { id: '3', name: 'Northwind Logistics', status: 'Inactive', owner: 'Sofia', value: 'RM 0' },
];

const COLUMNS: Column<Row>[] = [
  { key: 'name', header: 'Customer', cell: (r) => r.name },
  { key: 'status', header: 'Status', cell: (r) => <Badge tone={r.status === 'Active' ? 'success' : r.status === 'Lead' ? 'info' : 'neutral'}>{r.status}</Badge> },
  { key: 'owner', header: 'Owner', cell: (r) => r.owner },
  { key: 'value', header: 'Value', cell: (r) => r.value, align: 'end' },
];

const GALLERY_ERRORS = [{ field: 'gallery-email', message: 'Enter a valid email address.' }];

export function ComponentGallery() {
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  return (
    <div className={styles.page}>
      <title>Components | DoingAll (dev)</title>
      <meta name="robots" content="noindex" />
      <h1>Component gallery</h1>
      <p className={styles.muted}>Development only. Used by the accessibility and keyboard tests.</p>

      <Card as="section" title="Buttons">
        <div className={styles.row}>
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger" icon={<Trash2 size={16} aria-hidden="true" />}>
            Delete
          </Button>
          <Button size="sm">Small</Button>
          <Button
            loading={loading}
            loadingText="Saving…"
            onClick={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 1500);
            }}
          >
            Save
          </Button>
          <ButtonLink to="/" variant="secondary">
            Link button
          </ButtonLink>
          <IconButton label="Add item" icon={<Plus size={18} aria-hidden="true" />} />
        </div>
      </Card>

      <Card as="section" title="Form fields">
        <ErrorSummary errors={GALLERY_ERRORS} autoFocus={false} />
        <div className={styles.form}>
          <Field id="gallery-name" label="Name" required hint="As it appears on invoices.">
            {(props) => <Input {...props} defaultValue="Harbour Coffee Co." />}
          </Field>
          <Field id="gallery-email" label="Email" required error="Enter a valid email address.">
            {(props) => <Input {...props} type="email" defaultValue="not-an-email" />}
          </Field>
          <Field id="gallery-password" label="Password" required>
            {(props) => <PasswordInput {...props} defaultValue="correct horse battery" autoComplete="off" />}
          </Field>
          <Field id="gallery-status" label="Status">
            {(props) => (
              <Select {...props} defaultValue="LEAD">
                <option value="LEAD">Lead</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </Select>
            )}
          </Field>
          <Field id="gallery-notes" label="Notes">
            {(props) => <Textarea {...props} rows={3} />}
          </Field>
        </div>
      </Card>

      <Card as="section" title="Dialogs and toasts">
        <div className={styles.row}>
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            Open dialog
          </Button>
          <Button variant="danger" onClick={() => setConfirmOpen(true)}>
            Delete customer
          </Button>
          <Button variant="secondary" onClick={() => toast('Customer saved.', 'success')}>
            Show success toast
          </Button>
          <Button variant="secondary" onClick={() => toast('Could not save. Please try again.', 'error')}>
            Show error toast
          </Button>
        </div>
        <Dialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          title="Edit customer"
          description="Changes are saved when you press Save."
          footer={
            <>
              <Button variant="ghost" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => setDialogOpen(false)}>Save</Button>
            </>
          }
        >
          <Field id="dialog-name" label="Customer name" required>
            {(props) => <Input {...props} defaultValue="Lumen Studio" />}
          </Field>
        </Dialog>
        <ConfirmDialog
          open={confirmOpen}
          title="Delete Lumen Studio?"
          message="This customer and their notes are deleted permanently."
          confirmLabel="Delete customer"
          danger
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            setConfirmOpen(false);
            toast('Customer deleted.', 'success');
          }}
        />
      </Card>

      <Card as="section" title="Tabs">
        <Tabs
          label="Customer details"
          tabs={[
            { id: 'overview', label: 'Overview', content: <p>Harbour Coffee Co. has been a customer since March.</p> },
            { id: 'notes', label: 'Notes', content: <p>Prefers email. Renewal due next quarter.</p> },
            { id: 'tasks', label: 'Tasks', content: <p>Two open tasks.</p> },
          ]}
        />
      </Card>

      <Card as="section" title="Table and pagination">
        <Table caption="Customers" columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} />
        <Pagination page={page} pageSize={20} total={95} onChange={setPage} label="Customer pages" />
      </Card>

      <Card as="section" title="Badges, empty state and loading">
        <div className={styles.row}>
          <Badge>Neutral</Badge>
          <Badge tone="info">Info</Badge>
          <Badge tone="success">Done</Badge>
          <Badge tone="warning">Due soon</Badge>
          <Badge tone="danger">Overdue</Badge>
          <Badge tone="violet">AI-generated</Badge>
        </div>
        <EmptyState icon={<Inbox size={28} aria-hidden="true" />} title="No tasks yet" action={<Button size="sm">Add a task</Button>}>
          Tasks you create, or that a workflow launches, appear here.
        </EmptyState>
        <SkeletonLines lines={3} label="Loading customers…" />
      </Card>
    </div>
  );
}
