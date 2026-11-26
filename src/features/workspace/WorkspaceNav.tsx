import { NavLink } from 'react-router';
import { BarChart3, ClipboardList, Contact, History, LayoutDashboard, Settings, Sparkles, Users, Workflow, type LucideIcon } from 'lucide-react';
import { Badge } from '../../components/ui/Display';
import { ROLE_LABEL, ROLE_TONE } from '../../lib/labels';
import { useWorkspaceCtx } from './context';
import styles from './WorkspaceLayout.module.css';

interface Item {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Only OWNER and ADMIN see it (the API refuses everyone else anyway). */
  writeOnly?: boolean;
  end?: boolean;
}

const ITEMS: Item[] = [
  { path: '', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { path: 'customers', label: 'Customers', icon: Contact },
  { path: 'tasks', label: 'Tasks', icon: ClipboardList },
  { path: 'workflows', label: 'Workflows', icon: Workflow },
  { path: 'runs', label: 'Workflow runs', icon: History },
  { path: 'ai', label: 'AI Studio', icon: Sparkles, writeOnly: true },
  { path: 'team', label: 'Team', icon: Users },
  { path: 'reports', label: 'Reports', icon: BarChart3 },
  { path: 'settings', label: 'Settings', icon: Settings, writeOnly: true },
];

/** The workspace name, role and page links. Rendered in the sidebar and again inside the mobile drawer. */
export function WorkspaceNav() {
  const { orgId, workspace, canWrite } = useWorkspaceCtx();
  return (
    <>
      <div className={styles.workspace}>
        <p className={styles.workspaceName} data-testid="workspace-name">
          {workspace.name}
        </p>
        <Badge tone={ROLE_TONE[workspace.role]}>{ROLE_LABEL[workspace.role]}</Badge>
        <NavLink to="/app" end className={styles.switch}>
          All workspaces
        </NavLink>
      </div>
      <nav aria-label="Workspace">
        <ul className={styles.navList}>
          {ITEMS.filter((item) => canWrite || !item.writeOnly).map(({ path, label, icon: Icon, end }) => (
            <li key={label}>
              <NavLink to={path ? `/app/w/${orgId}/${path}` : `/app/w/${orgId}`} end={end} className={({ isActive }) => (isActive ? `${styles.link} ${styles.active}` : styles.link)}>
                <Icon size={18} aria-hidden="true" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
