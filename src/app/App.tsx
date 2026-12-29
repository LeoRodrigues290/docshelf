import { lazy, Suspense, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { GlobalAnnotationsModal } from '@/features/annotations/GlobalAnnotationsModal';
import { LibraryPage } from '@/features/library/LibraryPage';
import { ReaderPage } from '@/features/reader/ReaderPage';
import { SettingsProvider } from '@/features/settings/SettingsContext';

const EditorPage = lazy(() => import('@/features/editor/EditorPage'));

function AppRoutes() {
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <>
      <Routes>
        <Route path="/" element={<LibraryPage onOpenGlobalSearch={() => setSearchOpen(true)} />} />
        <Route
          path="/folder/:folderId"
          element={<LibraryPage onOpenGlobalSearch={() => setSearchOpen(true)} />}
        />
        <Route
          path="/doc/:docId"
          element={<ReaderPage onOpenGlobalSearch={() => setSearchOpen(true)} />}
        />
        <Route
          path="/doc/:docId/edit"
          element={
            <Suspense fallback={<div style={{ padding: 24 }}>Loading editor...</div>}>
              <EditorPage onOpenGlobalSearch={() => setSearchOpen(true)} />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <GlobalAnnotationsModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}

export function App() {
  return (
    <SettingsProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </SettingsProvider>
  );
}
