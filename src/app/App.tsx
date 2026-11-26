import { Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { SkeletonLines } from '../components/ui/Display';
import { LandingPage } from '../features/landing/LandingPage';
import { ComponentGallery, JoinPage, LoginPage, NotFoundPage, RegisterPage, WorkspaceRoute } from './lazy';
import { PublicLayout } from './PublicLayout';

/**
 * Routes. The landing page is part of the main bundle (it is the first thing most visitors
 * see); every other page is a separate chunk loaded on demand.
 */
export function App() {
  return (
    <Suspense fallback={<SkeletonLines lines={4} label="Loading…" />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<LandingPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="join" element={<JoinPage />} />
          {ComponentGallery ? <Route path="__components" element={<ComponentGallery />} /> : null}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="app/*" element={<WorkspaceRoute />} />
      </Routes>
    </Suspense>
  );
}
