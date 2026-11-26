// Lazy-loaded routes. The landing page imports none of these, so it never downloads the
// forms or the workspace bundle. `loadWorkspace` is also called early (while a visitor types
// their password, or clicks "Try the live demo") so the workspace chunk is ready on arrival.
import { lazy } from 'react';

// Prefetching the workspace also prefetches its first screen (the dashboard), so after login or
// "Try the live demo" nothing is left to download except data.
export const loadWorkspace = () => {
  void import('../features/workspace/pages').then((m) => m.loadDashboard());
  return import('../features/workspace/WorkspaceRoute');
};

export const LoginPage = lazy(() => import('../features/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
export const RegisterPage = lazy(() => import('../features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
export const JoinPage = lazy(() => import('../features/auth/JoinPage').then((m) => ({ default: m.JoinPage })));
export const NotFoundPage = lazy(() => import('../features/misc/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));
export const WorkspaceRoute = lazy(() => loadWorkspace().then((m) => ({ default: m.WorkspaceRoute })));
/** Dev-only component gallery (/__components). In production builds this whole branch is removed. */
export const ComponentGallery = import.meta.env.DEV ? lazy(() => import('../features/dev/ComponentGallery').then((m) => ({ default: m.ComponentGallery }))) : null;
