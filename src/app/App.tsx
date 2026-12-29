import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { GlobalAnnotationsModal } from '@/features/annotations/GlobalAnnotationsModal';
import { LibraryPage } from '@/features/library/LibraryPage';
import { ReaderPage } from '@/features/reader/ReaderPage';
import { SettingsProvider } from '@/features/settings/SettingsContext';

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
