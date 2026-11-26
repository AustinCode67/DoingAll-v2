import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type { RunTask } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Badge, Card } from '../../../components/ui/Display';
import { Table, type Column } from '../../../components/ui/Table';
import { formatDate, formatDateTime } from '../../../lib/format';
import { PRIORITY_LABEL, PRIORITY_TONE, RUN_STATUS_LABEL, RUN_STATUS_TONE, TASK_STATUS_LABEL, TASK_STATUS_TONE } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useRun } from '../data';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';
import { RunProgress } from './RunsPage';

const columns: Column<RunTask>[] = [
  {
    key: 'step',
    header: 'Step',
    cell: (t) => (
      <span className={shared.tableTitle}>
        {t.stepOrder}. {t.stepTitle}
      </span>
    ),
  },
  { key: 'status', header: 'Task status', cell: (t) => (t.task ? <Badge tone={TASK_STATUS_TONE[t.task.status]}>{TASK_STATUS_LABEL[t.task.status]}</Badge> : <Badge tone="danger">Task deleted</Badge>) },
  { key: 'priority', header: 'Priority', cell: (t) => (t.task ? <Badge tone={PRIORITY_TONE[t.task.priority]}>{PRIORITY_LABEL[t.task.priority]}</Badge> : '—') },
  {
    key: 'due',
    header: 'Due',
    cell: (t) =>
      t.task ? (
        <span className={shared.badges}>
          {formatDate(t.task.dueDate)}
          {t.task.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
        </span>
      ) : (
        '—'
      ),
  },
  { key: 'assignee', header: 'Assigned to', cell: (t) => (t.task ? (t.task.assignee?.fullName ?? 'Unassigned') : '—') },
];

export function RunPage() {
  const { orgId } = useWorkspaceCtx();
  const { runId } = useParams();
  const run = useRun(orgId, runId);
  const base = `/app/w/${orgId}`;
  return (
    <div className={shared.page}>
      <Link to={`${base}/runs`} className={shared.link}>
        <ArrowLeft size={16} aria-hidden="true" /> &nbsp;All runs
      </Link>
      <QueryBoundary query={run} label="Loading the run…">
        {({ run: summary, tasks }) => (
          <>
            <PageHeader
              title={summary.workflowName}
              description={
                <>
                  <Badge tone={RUN_STATUS_TONE[summary.status]}>{RUN_STATUS_LABEL[summary.status]}</Badge>
                  <span> &nbsp;Started {formatDateTime(summary.startedAt)}{summary.startedBy ? ` by ${summary.startedBy.fullName}` : ''}</span>
                </>
              }
            />
            <Card as="section" title="Progress">
              <RunProgress run={summary} />
              <p className={shared.muted}>
                {summary.doneTasks} done, {summary.inProgressTasks} in progress, {summary.todoTasks} to do
                {summary.missingTasks ? `, ${summary.missingTasks} deleted` : ''}. This page refreshes when you come back to the tab, and after you change a task.
              </p>
            </Card>
            <Table caption="Tasks created by this run" columns={columns} rows={tasks} rowKey={(t) => String(t.stepOrder)} />
            <p>
              <Link to={`${base}/tasks`} className={shared.link}>
                Open the task list
              </Link>
            </p>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
