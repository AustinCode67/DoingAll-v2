import { createContext, useContext } from 'react';
import type { AuthUser, WorkspaceSummary } from '../../../shared/api';

export interface WorkspaceContextValue {
  orgId: string;
  workspace: WorkspaceSummary;
  user: AuthUser;
  /** OWNER or ADMIN: may create, edit and delete. (shared/permissions.ts level "write") */
  canWrite: boolean;
  /** OWNER only: team and invitations. (level "owner") */
  isOwner: boolean;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/** The current workspace, the signed-in user and what their role allows. Only valid inside the workspace layout. */
export function useWorkspaceCtx(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspaceCtx must be used inside the workspace layout.');
  return value;
}
