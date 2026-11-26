import { Link, useNavigate } from 'react-router';
import { Eye, Pencil, Play, Plus, Trash2, Workflow as WorkflowIcon } from 'lucide-react';
import type { WorkflowSummary } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button, ButtonLink } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { Badge, EmptyState } from '../../../components/ui/Display';
import { useDialogState } from '../../../components/ui/FormDialog';
import { Pagination } from '../../../components/ui/Pagination';
import { Table, type Column } from '../../../components/ui/Table';
import { useToast } from '../../../components/ui/Toast';
import { formatDateTime } from '../../../lib/format';
import { WORKFLOW_STATUS_LABEL, WORKFLOW_STATUS_TONE } from '../../../lib/labels';
import { errorMessage } from '../../../lib/session';
import { useWorkspaceCtx } from '../context';
import { useDeleteWorkflow, useWorkflows } from '../data';
import { LaunchDialog } from '../LaunchDialog';
import { useUrlParams } from '../list-controls';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';

export function WorkflowsPage() {
  const { orgId, canWrite } = useWorkspaceCtx();
  const url = useUrlParams();
  const navigate = useNavigate();
  const workflows = useWorkflows(orgId, { page: url.page, pageSize: 20 });
  const launcher = useDialogState<WorkflowSummary>();
  const remover = useDialogState<WorkflowSummary>();
  const del = useDeleteWorkflow(orgId);
  const toast = useToast();
  const base = `/app/w/${orgId}`;

  const columns: Column<WorkflowSummary>[] = [
    {
      key: 'name',
      header: 'Workflow',
      cell: (w) => (
        <Link to={`${base}/workflows/${w.id}`} className={shared.tableLink}>
          {w.name}
        </Link>
      ),
    },
    { key: 'status', header: 'Status', cell: (w) => <Badge tone={WORKFLOW_STATUS_TONE[w.status]}>{WORKFLOW_STATUS_LABEL[w.status]}</Badge> },
    { key: 'steps', header: 'Steps', cell: (w) => w.stepCount, align: 'end' },
    {
      key: 'runs',
      header: 'Runs',
      cell: (w) =>
        w.runCount > 0 ? (
          <Link to={`${base}/runs?workflowId=${w.id}`} className={shared.tableLink}>
            {w.runCount}
            <span className="sr-only"> runs of {w.name}</span>
          </Link>
        ) : (
          0
        ),
      align: 'end',
    },
    { key: 'updated', header: 'Updated', cell: (w) => formatDateTime(w.updatedAt) },
    {
      key: 'actions',
      header: 'Actions',
      cell: (w) => (
        <div className={shared.cellActions}>
          {canWrite && w.status === 'ACTIVE' ? (
            <Button size="sm" icon={<Play size={16} aria-hidden="true" />} aria-label={`Launch ${w.name}`} onClick={() => launcher.show(w)}>
              Launch
            </Button>
          ) : null}
          <ButtonLink to={`${base}/workflows/${w.id}`} variant="secondary" size="sm" icon={canWrite && w.status === 'DRAFT' ? <Pencil size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />} aria-label={`${canWrite && w.status === 'DRAFT' ? 'Edit' : 'View'} ${w.name}`}>
            {canWrite && w.status === 'DRAFT' ? 'Edit' : 'View'}
          </ButtonLink>
          {canWrite && w.status === 'DRAFT' ? (
            <Button variant="secondary" size="sm" icon={<Trash2 size={16} aria-hidden="true" />} aria-label={`Delete ${w.name}`} onClick={() => remover.show(w)}>
              Delete
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className={shared.page}>
      <PageHeader
        title="Workflows"
        description="Repeatable processes. Launch one and every step becomes a task."
        actions={
          canWrite ? (
            <ButtonLink to={`${base}/workflows/new`} icon={<Plus size={18} aria-hidden="true" />}>
              New workflow
            </ButtonLink>
          ) : null
        }
      />
      <QueryBoundary query={workflows} label="Loading workflows…">
        {(data) => (
          <>
            <Table
              caption="Workflows"
              captionHidden
              columns={columns}
              rows={data.items}
              rowKey={(w) => w.id}
              empty={
                <EmptyState
                  titleAs="h2"
                  icon={<WorkflowIcon size={28} aria-hidden="true" />}
                  title="No workflows yet"
                  action={
                    canWrite ? (
                      <ButtonLink to={`${base}/ai`} icon={<Plus size={18} aria-hidden="true" />}>
                        Draft one with AI Studio
                      </ButtonLink>
                    ) : undefined
                  }
                >
                  Build one step by step{canWrite ? ', or let AI Studio suggest a first draft.' : '.'}
                </EmptyState>
              }
            />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page) => url.set({ page: String(page) })} label="Workflow pages" />
          </>
        )}
      </QueryBoundary>
      <LaunchDialog key={launcher.id} open={launcher.open} onClose={launcher.hide} workflow={launcher.item ? { id: launcher.item.id, name: launcher.item.name, stepCount: launcher.item.stepCount } : null} onLaunched={(result) => navigate(`${base}/runs/${result.runId}`)} />
      <ConfirmDialog
        open={remover.open}
        title="Delete workflow?"
        message={`Delete the draft "${remover.item?.name ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete workflow"
        danger
        onCancel={remover.hide}
        onConfirm={async () => {
          try {
            await del.mutateAsync(remover.item!.id);
            toast('Workflow deleted.', 'success');
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
          remover.hide();
        }}
      />
    </div>
  );
}
