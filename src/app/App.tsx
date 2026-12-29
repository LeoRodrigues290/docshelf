import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { GlobalAnnotationsModal } from '@/features/annotations/GlobalAnnotationsModal';
import { LibraryPage } from '@/features/library/LibraryPage';
import { ReaderPage } from '@/features/reader/ReaderPage';
import { SettingsProvider } from '@/features/settings/SettingsContext';

const EditorPage = lazy(() => import('@/features/editor/EditorPage'));

function AppRoutes() {
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest('.cm-editor'))
      ) {
        return;
      }
      e.preventDefault();
      setSearchOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
