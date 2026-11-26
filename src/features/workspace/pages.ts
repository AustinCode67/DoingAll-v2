// Each workspace screen is its own chunk, so opening the dashboard does not download the AI
// Studio or the workflow builder. `loadDashboard` is also called early (see src/app/lazy.ts) so
// the first screen after login or "Try the live demo" is already downloaded.
import { lazy } from 'react';

export const loadDashboard = () => import('./pages/DashboardPage');

export const DashboardPage = lazy(() => loadDashboard().then((m) => ({ default: m.DashboardPage })));
export const CustomersPage = lazy(() => import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage })));
export const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
export const WorkflowsPage = lazy(() => import('./pages/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage })));
export const WorkflowPage = lazy(() => import('./pages/WorkflowPage').then((m) => ({ default: m.WorkflowPage })));
export const RunsPage = lazy(() => import('./pages/RunsPage').then((m) => ({ default: m.RunsPage })));
export const RunPage = lazy(() => import('./pages/RunPage').then((m) => ({ default: m.RunPage })));
export const AiStudioPage = lazy(() => import('./pages/AiStudioPage').then((m) => ({ default: m.AiStudioPage })));
export const TeamPage = lazy(() => import('./pages/TeamPage').then((m) => ({ default: m.TeamPage })));
export const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
export const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
