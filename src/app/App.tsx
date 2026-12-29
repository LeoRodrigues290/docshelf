import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { LibraryPage } from '@/features/library/LibraryPage';
import { ReaderPage } from '@/features/reader/ReaderPage';

export function App() {
  return (
    <SettingsProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LibraryPage />} />
          <Route path="/folder/:folderId" element={<LibraryPage />} />
          <Route path="/doc/:docId" element={<ReaderPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SettingsProvider>
  );
}
