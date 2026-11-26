// TEMPORARY (Phase 6): a minimal signed-in area so "Try the live demo", register and login
// finish somewhere real. Phase 7 replaces this file with the full workspace (dashboard,
// customers, tasks, team, workflows, AI Studio).
import { useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, LogOut, RotateCcw } from 'lucide-react';
import type { DemoResetResponse, SessionResponse } from '../../../shared/api';
import { Logo } from '../../components/Logo';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Badge, Card, EmptyState, SkeletonLines } from '../../components/ui/Display';
import { useToast } from '../../components/ui/Toast';
import { api } from '../../lib/api';
import { errorMessage, SESSION_KEY, useLogout, useSession } from '../../lib/session';
import styles from './WorkspaceRoute.module.css';

export function WorkspaceRoute() {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) {
    return (
      <main id="main" className={styles.main}>
        <SkeletonLines lines={4} label="Loading your workspace…" />
      </main>
    );
  }
  if (!session.data) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;

  return <Shell session={session.data} />;
}

function Shell({ session }: { session: SessionResponse }) {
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
      <main id="main" tabIndex={-1} className={styles.main}>
        {session.user.isDemo ? <DemoBanner /> : null}
        <Routes>
          <Route index element={<Picker session={session} />} />
          <Route path="w/:workspaceId/*" element={<WorkspaceHome session={session} />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </main>
    </>
  );
}

function DemoBanner() {
  const [confirming, setConfirming] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const reset = useMutation({ mutationFn: () => api<DemoResetResponse>('/api/v1/demo/reset', { method: 'POST' }) });
  return (
    <section className={styles.banner} aria-label="Demo notice">
      <p>
        <Badge tone="violet">Demo</Badge> Demo workspace: data is fictional and resets automatically within 24 hours.
      </p>
      <Button variant="secondary" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={() => setConfirming(true)}>
        Reset demo
      </Button>
      <ConfirmDialog
        open={confirming}
        title="Reset the demo workspace?"
        message="All changes you made in the demo are deleted and the sample data is restored."
        confirmLabel="Reset demo"
        danger
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          try {
            const { workspaceId } = await reset.mutateAsync();
            await qc.invalidateQueries({ queryKey: SESSION_KEY });
            setConfirming(false);
            navigate(`/app/w/${workspaceId}`, { replace: true });
            toast('The demo has been reset.', 'success');
          } catch (err) {
            setConfirming(false);
            toast(errorMessage(err), 'error');
          }
        }}
      />
    </section>
  );
}

function Picker({ session }: { session: SessionResponse }) {
  return (
    <div className={styles.page}>
      <title>Your workspaces | DoingAll</title>
      <h1 className={styles.title}>Your workspaces</h1>
      {session.workspaces.length ? (
        <ul className={styles.list}>
          {session.workspaces.map((w) => (
            <li key={w.id}>
              <Card
                title={w.name}
                actions={
                  <ButtonLink to={`/app/w/${w.id}`} size="sm" aria-label={`Open ${w.name}`}>
                    Open
                  </ButtonLink>
                }
              >
                <p className={styles.meta}>
                  {w.industry} · <Badge tone="info">{w.role.toLowerCase()}</Badge>
                </p>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState titleAs="h2" icon={<Building2 size={28} aria-hidden="true" />} title="No workspaces yet">
          Creating a workspace is part of the workspace screens, which are being built next.
        </EmptyState>
      )}
    </div>
  );
}

function WorkspaceHome({ session }: { session: SessionResponse }) {
  const { workspaceId } = useParams();
  const workspace = session.workspaces.find((w) => w.id === workspaceId);
  if (!workspace) {
    return (
      <div className={styles.page}>
        <title>Workspace not found | DoingAll</title>
        <h1 className={styles.title}>Workspace not found</h1>
        <EmptyState titleAs="h2" title="You do not have access to this workspace" action={<ButtonLink to="/app">Your workspaces</ButtonLink>} />
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <title>{`${workspace.name} | DoingAll`}</title>
      <h1 className={styles.title}>{workspace.name}</h1>
      <Card title="You're in">
        <p>
          Signed in as <strong>{session.user.email}</strong> with the <Badge tone="info">{workspace.role.toLowerCase()}</Badge> role.
        </p>
        <p className={styles.meta}>The dashboard, customers, tasks, team, workflows and AI Studio screens are being built next.</p>
      </Card>
    </div>
  );
}
