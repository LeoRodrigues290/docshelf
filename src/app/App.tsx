import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { SettingsProvider } from '@/features/settings/SettingsContext';
import { Layout } from './Layout';

function LibraryPlaceholder() {
  return (
    <Layout>
      <section>
        <h1>Library</h1>
        <p>Your documents and folders will appear here.</p>
      </section>
    </Layout>
  );
}

export function App() {
  return (
    <SettingsProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LibraryPlaceholder />} />
          <Route path="/folder/:folderId" element={<LibraryPlaceholder />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </SettingsProvider>
  );
}
