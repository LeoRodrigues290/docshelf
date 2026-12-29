import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource-variable/source-serif-4';
import './styles/reset.css';
import './styles/tokens.css';
import './styles/themes.css';
import { applySettingsToDocument, loadSettings } from './features/settings/settingsStore';
import { App } from './app/App';

applySettingsToDocument(loadSettings());

if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
  void navigator.storage.persist().catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
