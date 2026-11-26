import { Link } from 'react-router';
import { History } from 'lucide-react';
import type { RunSummary } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { Badge, EmptyState } from '../../../components/ui/Display';
import { Pagination } from '../../../components/ui/Pagination';
import { Table, type Column } from '../../../components/ui/Table';
import { formatDateTime, plural } from '../../../lib/format';
import { RUN_STATUS_LABEL, RUN_STATUS_TONE } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useRuns } from '../data';
import { useUrlParams } from '../list-controls';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';

/** Done / total as a native progress bar plus words, so it never relies on colour or length alone. */
export function RunProgress({ run }: { run: RunSummary }) {
  return (
    <div className={shared.progress}>
      <progress max={Math.max(run.totalTasks, 1)} value={run.doneTasks} aria-label={`Progress of the ${run.workflowName} run`} />
      <span>
        {run.doneTasks} of {plural(run.totalTasks, 'task')} done ({run.progressPercent}%)
      </span>
    </div>
  );
}

export function RunsPage() {
  const { orgId } = useWorkspaceCtx();
  const url = useUrlParams();
  const workflowId = url.get('workflowId');
  const runs = useRuns(orgId, { workflowId, page: url.page, pageSize: 20 });
  const base = `/app/w/${orgId}`;

  const columns: Column<RunSummary>[] = [
    {
      key: 'workflow',
      header: 'Workflow',
      cell: (r) => (
        <Link to={`${base}/runs/${r.id}`} className={shared.tableLink}>
          {r.workflowName}
        </Link>
      ),
    },
    { key: 'started', header: 'Started', cell: (r) => formatDateTime(r.startedAt) },
    { key: 'by', header: 'Started by', cell: (r) => r.startedBy?.fullName ?? '—' },
    { key: 'progress', header: 'Progress', cell: (r) => <RunProgress run={r} /> },
    { key: 'status', header: 'Status', cell: (r) => <Badge tone={RUN_STATUS_TONE[r.status]}>{RUN_STATUS_LABEL[r.status]}</Badge> },
  ];

  return (
    <div className={shared.page}>
      <PageHeader title="Workflow runs" description="Each launch of a workflow. Progress follows the status of its tasks." />
      {workflowId ? (
        <div className={shared.toolbar}>
          <p>Showing the runs of one workflow.</p>
          <Button variant="secondary" size="sm" onClick={() => url.set({ workflowId: null })}>
            Show all runs
          </Button>
        </div>
      ) : null}
      <QueryBoundary query={runs} label="Loading runs…">
        {(data) => (
          <>
            <Table
              caption="Workflow runs"
              captionHidden
              columns={columns}
              rows={data.items}
              rowKey={(r) => r.id}
              empty={
                <EmptyState titleAs="h2" icon={<History size={28} aria-hidden="true" />} title="No runs yet">
                  Launch an active workflow and its progress will appear here.
                </EmptyState>
              }
            />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page) => url.set({ page: String(page) })} label="Run pages" />
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
