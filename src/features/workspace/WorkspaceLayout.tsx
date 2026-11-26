import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { LogOut, Menu } from 'lucide-react';
import { can } from '../../../shared/permissions';
import { Logo } from '../../components/Logo';
import { Button, ButtonLink, IconButton } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { EmptyState, SkeletonLines } from '../../components/ui/Display';
import { useLogout, useSession } from '../../lib/session';
import { WorkspaceContext, type WorkspaceContextValue } from './context';
import { DemoBanner } from './DemoBanner';
import { WorkspaceNav } from './WorkspaceNav';
import styles from './WorkspaceLayout.module.css';

/**
 * Everything inside one workspace: skip link, header, sidebar (a drawer below 768 px), the demo
 * banner and the page. The role comes from the session the server already gave us.
 */
export function WorkspaceLayout() {
  const { workspaceId = '' } = useParams();
  const session = useSession().data;
  const logout = useLogout();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const lastPath = useRef<string | null>(null);

  // Going to another page closes the mobile menu (adjusted while rendering, no extra effect render).
  if (pathname !== menuPath) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  // After moving to another page, put keyboard/screen-reader focus on the page content (not on
  // filters or the URL query, which do not change the path). Not on the first load.
  useEffect(() => {
    const previous = lastPath.current;
    lastPath.current = pathname;
    if (previous === null || previous === pathname) return;
    document.getElementById('main')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);

  const workspace = session?.workspaces.find((w) => w.id === workspaceId);
  const value = useMemo<WorkspaceContextValue | null>(
    () => (session && workspace ? { orgId: workspace.id, workspace, user: session.user, canWrite: can(workspace.role, 'write'), isOwner: can(workspace.role, 'owner') } : null),
    [session, workspace],
  );
  if (!session) return null;

  if (!value) {
    return (
      <main id="main" tabIndex={-1} className={styles.lonely}>
        <title>Workspace not found | DoingAll</title>
        <h1 className={styles.lonelyTitle}>Workspace not found</h1>
        <EmptyState titleAs="h2" title="You do not have access to this workspace" action={<ButtonLink to="/app">Your workspaces</ButtonLink>}>
          It may not exist, or you may not be a member.
        </EmptyState>
      </main>
    );
  }

  return (
    <WorkspaceContext value={value}>
      <meta name="robots" content="noindex" />
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <IconButton className={styles.menuButton} label="Open menu" aria-haspopup="dialog" aria-expanded={menuOpen} icon={<Menu size={22} aria-hidden="true" />} onClick={() => setMenuOpen(true)} />
          <Link to={`/app/w/${value.orgId}`} className={styles.brand}>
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
      <div className={styles.body}>
        <div className={styles.sidebar}>
          <WorkspaceNav />
        </div>
        <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} label="Menu">
          <WorkspaceNav />
        </Drawer>
        <main id="main" tabIndex={-1} className={styles.main}>
          {session.user.isDemo ? <DemoBanner /> : null}
          <Suspense fallback={<SkeletonLines lines={5} label="Loading page…" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </WorkspaceContext>
  );
}
