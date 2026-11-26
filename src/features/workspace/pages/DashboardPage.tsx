import { Link } from 'react-router';
import { CheckCircle2, ClipboardPlus, Play, UserPlus } from 'lucide-react';
import type { ActivityItem, TaskStatus } from '../../../../shared/api';
import { QueryBoundary } from '../../../components/QueryBoundary';
import { Card, EmptyState } from '../../../components/ui/Display';
import { formatDateTime } from '../../../lib/format';
import { TASK_STATUS_LABEL } from '../../../lib/labels';
import { useWorkspaceCtx } from '../context';
import { useDashboard } from '../data';
import { PageHeader } from '../PageHeader';
import shared from '../shared.module.css';
import styles from './DashboardPage.module.css';

const ACTIVITY: Record<ActivityItem['type'], { label: string; icon: typeof Play }> = {
  TASK_CREATED: { label: 'Task created', icon: ClipboardPlus },
  TASK_COMPLETED: { label: 'Task completed', icon: CheckCircle2 },
  CUSTOMER_ADDED: { label: 'Customer added', icon: UserPlus },
  RUN_STARTED: { label: 'Workflow launched', icon: Play },
};

export function DashboardPage() {
  const { orgId, workspace, user } = useWorkspaceCtx();
  const dashboard = useDashboard(orgId);
  const firstName = user.fullName.split(' ')[0];
  const base = `/app/w/${orgId}`;

  return (
    <div className={shared.page}>
      <PageHeader title="Dashboard" description={`Welcome back, ${firstName}. Here is what is happening in ${workspace.name}.`} />
      <QueryBoundary query={dashboard} label="Loading the dashboard…" lines={6}>
        {({ kpis, tasksByStatus, recentActivity }) => {
          const tiles = [
            { label: 'Open tasks', value: kpis.openTasks, to: `${base}/tasks` },
            { label: 'Overdue tasks', value: kpis.overdueTasks, to: `${base}/tasks?overdue=true` },
            { label: 'Done in the last 7 days', value: kpis.doneLast7Days, to: `${base}/tasks?status=DONE` },
            { label: 'Leads', value: kpis.leads, to: `${base}/customers?status=LEAD` },
            { label: 'Active customers', value: kpis.activeCustomers, to: `${base}/customers?status=ACTIVE` },
            { label: 'Running workflows', value: kpis.runningWorkflows, to: `${base}/runs` },
          ];
          const statuses: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'DONE'];
          const total = statuses.reduce((sum, s) => sum + tasksByStatus[s], 0);
          return (
            <>
              <ul className={`${shared.cards} ${shared.plain}`} aria-label="Key numbers">
                {tiles.map((tile) => (
                  <li key={tile.label}>
                    <Link to={tile.to} className={styles.kpi} data-testid="kpi">
                      <span className={styles.value}>{tile.value}</span>
                      <span className={styles.label}>{tile.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className={styles.columns}>
                <Card as="section" title="Tasks by status">
                  {total === 0 ? (
                    <p className={shared.muted}>No tasks yet.</p>
                  ) : (
                    <ul className={`${styles.bars} ${shared.plain}`}>
                      {statuses.map((status) => {
                        const percent = Math.round((tasksByStatus[status] / total) * 100);
                        return (
                          <li key={status}>
                            <p className={styles.barText}>
                              <span>{TASK_STATUS_LABEL[status]}</span>
                              <span>
                                {tasksByStatus[status]} ({percent}%)
                              </span>
                            </p>
                            <div className={styles.track} aria-hidden="true">
                              <span className={`${styles.fill} ${styles[status]}`} style={{ width: `${percent}%` }} />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
                <Card as="section" title="Recent activity">
                  {recentActivity.length === 0 ? (
                    <EmptyState title="Nothing yet" titleAs="h3">
                      Activity appears here as you add customers and tasks.
                    </EmptyState>
                  ) : (
                    <ol className={`${styles.activity} ${shared.plain}`}>
                      {recentActivity.map((item, i) => {
                        const { label, icon: Icon } = ACTIVITY[item.type];
                        return (
                          <li key={`${item.at}-${i}`}>
                            <Icon size={18} aria-hidden="true" />
                            <div>
                              <p>
                                <strong>{label}:</strong> {item.title}
                              </p>
                              <p className={styles.time}>{formatDateTime(item.at)}</p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </Card>
              </div>
            </>
          );
        }}
      </QueryBoundary>
    </div>
  );
}
