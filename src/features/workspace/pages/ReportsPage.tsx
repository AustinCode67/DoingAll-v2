import { RefreshCw } from 'lucide-react';
import type { MetricKey, Metrics } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Display';
import { formatDateTime } from '../../../lib/format';
import { METRIC_LABEL } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useReport } from '../data';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';
import styles from './ReportsPage.module.css';

const GROUPS: { title: string; keys: MetricKey[] }[] = [
  { title: 'Tasks', keys: ['tasksTotal', 'tasksDone', 'tasksInProgress', 'tasksOverdue', 'tasksUnassignedOpen', 'tasksUrgentOpen'] },
  { title: 'Customers', keys: ['customersTotal', 'customersLeads'] },
  { title: 'Workflows', keys: ['workflowRunsTotal', 'workflowRunsIncomplete', 'workflowRunsMissingTasks', 'workflowLinkedTasksTotal', 'workflowLinkedTasksDone'] },
];

const percent = (part: number, whole: number) => (whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`);

/** The numbers the AI recommendations are built from, so a reader can check them. */
function derived(m: Metrics) {
  return [
    { label: 'Share of tasks done', value: percent(m.tasksDone, m.tasksTotal) },
    { label: 'Share of customers who are leads', value: percent(m.customersLeads, m.customersTotal) },
    { label: 'Share of workflow tasks done', value: percent(m.workflowLinkedTasksDone, m.workflowLinkedTasksTotal) },
  ];
}

export function ReportsPage() {
  const { orgId } = useWorkspaceCtx();
  const report = useReport(orgId);
  return (
    <div className={shared.page}>
      <PageHeader
        title="Reports"
        description="A snapshot of how the workspace is doing."
        actions={
          <Button variant="secondary" icon={<RefreshCw size={18} aria-hidden="true" />} loading={report.isFetching && !report.isPending} loadingText="Refreshing…" onClick={() => void report.refetch()}>
            Refresh
          </Button>
        }
      />
      <QueryBoundary query={report} label="Loading the report…" lines={6}>
        {({ metrics, generatedAt }) => (
          <>
            <p className={shared.muted}>Generated {formatDateTime(generatedAt)}.</p>
            <div className={styles.groups}>
              {GROUPS.map((group) => (
                <Card key={group.title} as="section" title={group.title}>
                  <dl className={styles.list}>
                    {group.keys.map((key) => (
                      <div key={key} className={styles.row}>
                        <dt>{METRIC_LABEL[key]}</dt>
                        <dd data-testid={`metric-${key}`}>{metrics[key]}</dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              ))}
              <Card as="section" title="Rates">
                <dl className={styles.list}>
                  {derived(metrics).map((item) => (
                    <div key={item.label} className={styles.row}>
                      <dt>{item.label}</dt>
                      <dd>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </div>
          </>
        )}
      </QueryBoundary>
    </div>
  );
}
