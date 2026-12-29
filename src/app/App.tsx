import { lazy, Suspense, useState } from 'react';
import {
  createBrowserRouter,
  Navigate,
  Outlet,
  RouterProvider,
  type RouteObject,
} from 'react-router';
import { GlobalSearchProvider } from '@/features/annotations/GlobalSearchContext';
import { LibraryPage } from '@/features/library/LibraryPage';
import { ReaderPage } from '@/features/reader/ReaderPage';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { SyncProvider } from '@/features/sync/SyncContext';
import { SyncNotice } from '@/features/sync/SyncNotice';
import { CrashScreen } from './CrashScreen';
import { ErrorBoundary } from './ErrorBoundary';

const EditorPage = lazy(() => import('@/features/editor/EditorPage'));

function AppShell() {
  return (
    <GlobalSearchProvider>
      <Outlet />
      <SyncNotice />
    </GlobalSearchProvider>
  );
}

const ROUTES: RouteObject[] = [
  {
    element: <AppShell />,
    errorElement: <CrashScreen />,
    children: [
      { path: '/', element: <LibraryPage /> },
      { path: '/folder/:folderId', element: <LibraryPage /> },
      { path: '/doc/:docId', element: <ReaderPage /> },
      {
        path: '/doc/:docId/edit',
        element: (
          <Suspense fallback={<div style={{ padding: 24 }}>Loading editor...</div>}>
            <EditorPage />
          </Suspense>
        ),
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
];

export function App() {
  const [router] = useState(() => createBrowserRouter(ROUTES));
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <SyncProvider>
          <RouterProvider router={router} />
        </SyncProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}
