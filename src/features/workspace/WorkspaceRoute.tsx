// Everything under /app: sign-in guard, workspace picker, and the workspace screens.
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import type { SessionResponse } from '../../../shared/api';
import { Logo } from '../../components/Logo';
import { Button } from '../../components/ui/Button';
import { SkeletonLines } from '../../components/ui/Display';
import { useLogout, useSession } from '../../lib/session';
import { PickerPage } from './PickerPage';
import { AiStudioPage, CustomersPage, DashboardPage, ReportsPage, RunPage, RunsPage, SettingsPage, TasksPage, TeamPage, WorkflowPage, WorkflowsPage } from './pages';
import { WorkspaceLayout } from './WorkspaceLayout';
import styles from './WorkspaceLayout.module.css';

export function WorkspaceRoute() {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) {
    return (
      <main id="main" className={styles.lonely}>
        <SkeletonLines lines={4} label="Loading your workspace…" />
      </main>
    );
  }
  if (session.isError) {
    // The API could not be reached (queries already retried once). Do not claim the user is signed out.
    return (
      <main id="main" className={styles.lonely}>
        <title>Something went wrong | DoingAll</title>
        <h1 className={styles.lonelyTitle}>We could not load your session</h1>
        <Button onClick={() => void session.refetch()}>Try again</Button>
      </main>
    );
  }
  if (!session.data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  return (
    <Routes>
      <Route index element={<PickerShell session={session.data} />} />
      <Route path="w/:workspaceId" element={<WorkspaceLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="customers" element={<CustomersPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="workflows" element={<WorkflowsPage />} />
        <Route path="workflows/:workflowId" element={<WorkflowPage />} />
        <Route path="runs" element={<RunsPage />} />
        <Route path="runs/:runId" element={<RunPage />} />
        <Route path="ai" element={<AiStudioPage />} />
        <Route path="team" element={<TeamPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="." replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}

/** The picker has no sidebar: just a header with the logo and "Log out". */
function PickerShell({ session }: { session: SessionResponse }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <>
      <meta name="robots" content="noindex" />
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/app" className={styles.brand}>
            <Logo />
          </Link>
          <p className={styles.user}>
            <span className="sr-only">Signed in as </span>
            {session.user.fullName}
          </p>
          <Button variant="ghost" size="sm" icon={<LogOut size={16} aria-hidden="true" />} loading={logout.isPending} loadingText="Logging out…" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/') })}>
            Log out
          </Button>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={styles.main} style={{ maxWidth: 1100, margin: '0 auto', width: '100%' }}>
        <PickerPage session={session} />
      </main>
    </>
  );
}
