import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Building2, Plus } from 'lucide-react';
import type { SessionResponse } from '../../../shared/api';
import { Button } from '../../components/ui/Button';
import { Badge, Card, EmptyState } from '../../components/ui/Display';
import type { FormError } from '../../components/ui/ErrorSummary';
import { FormDialog, useDialogState } from '../../components/ui/FormDialog';
import { useToast } from '../../components/ui/Toast';
import { serverErrors } from '../../lib/form';
import { INDUSTRY_LABEL, ROLE_LABEL, ROLE_TONE } from '../../lib/labels';
import { useCreateWorkspace } from './data';
import { PageHeader } from './PageHeader';
import { validateWorkspace, WORKSPACE_FIELDS, WorkspaceFields, type WorkspaceValues } from './WorkspaceFields';
import styles from './shared.module.css';

function CreateWorkspaceDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const create = useCreateWorkspace();
  const toast = useToast();
  const [values, setValues] = useState<WorkspaceValues>({ name: '', industry: '', description: '' });
  const [errors, setErrors] = useState<FormError[]>([]);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title="Create a workspace"
      description="A workspace holds your customers, tasks, team and workflows. You become its owner."
      submitLabel="Create workspace"
      busyLabel="Creating…"
      busy={create.isPending}
      errors={errors}
      onSubmit={() => {
        const result = validateWorkspace(values, 'new-workspace');
        setErrors(result.errors);
        if (!result.input) return;
        create.mutate(result.input, {
          onSuccess: (workspace) => {
            toast(`Workspace "${workspace.name}" created.`, 'success');
            onClose();
            onCreated(workspace.id);
          },
          onError: (err) => setErrors(serverErrors(err, 'new-workspace', WORKSPACE_FIELDS)),
        });
      }}
    >
      <WorkspaceFields prefix="new-workspace" values={values} onChange={setValues} errors={errors} />
    </FormDialog>
  );
}

export function PickerPage({ session }: { session: SessionResponse }) {
  const dialog = useDialogState();
  const navigate = useNavigate();
  const { workspaces } = session;
  return (
    <div className={styles.page}>
      <PageHeader
        title="Your workspaces"
        description="Pick a workspace to open, or create a new one."
        actions={
          session.user.isDemo ? null : (
            <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => dialog.show()}>
              Create workspace
            </Button>
          )
        }
      />
      {workspaces.length ? (
        <ul className={`${styles.cards} ${styles.plain}`}>
          {workspaces.map((w) => (
            <li key={w.id}>
              <Card title={w.name} actions={<Badge tone={ROLE_TONE[w.role]}>{ROLE_LABEL[w.role]}</Badge>}>
                <p className={styles.muted}>{INDUSTRY_LABEL[w.industry] ?? w.industry}</p>
                <p>
                  <Link to={`/app/w/${w.id}`} className={styles.link}>
                    Open workspace<span className="sr-only"> {w.name}</span>
                  </Link>
                </p>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          titleAs="h2"
          icon={<Building2 size={28} aria-hidden="true" />}
          title="No workspaces yet"
          action={
            <Button icon={<Plus size={18} aria-hidden="true" />} onClick={() => dialog.show()}>
              Create your first workspace
            </Button>
          }
        >
          Create a workspace to start adding customers and tasks.
        </EmptyState>
      )}
      <CreateWorkspaceDialog key={dialog.id} open={dialog.open} onClose={dialog.hide} onCreated={(id) => navigate(`/app/w/${id}`)} />
    </div>
  );
}
