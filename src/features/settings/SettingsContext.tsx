import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { applySettingsToDocument, loadSettings, saveSettings } from './settingsStore';
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  type LibraryViewMode,
  type ReaderSettings,
  type ThemeMode,
} from './types';

interface SettingsContextValue {
  settings: ReaderSettings;
  setTheme: (theme: ThemeMode) => void;
  stepFontSize: (delta: number) => void;
  stepLineHeight: (delta: number) => void;
  setLibraryView: (view: LibraryViewMode) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ReaderSettings>(() => loadSettings());

  useEffect(() => {
    applySettingsToDocument(settings);
    saveSettings(settings);
  }, [settings]);

  const setTheme = useCallback((theme: ThemeMode) => {
    setSettings((prev) => ({ ...prev, theme }));
  }, []);

  const stepFontSize = useCallback((delta: number) => {
    setSettings((prev) => ({
      ...prev,
      fontSize: Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, prev.fontSize + delta)),
    }));
  }, []);

  const stepLineHeight = useCallback((delta: number) => {
    setSettings((prev) => ({
      ...prev,
      lineHeight: Number(
        Math.min(LINE_HEIGHT_MAX, Math.max(LINE_HEIGHT_MIN, prev.lineHeight + delta)).toFixed(2),
      ),
    }));
  }, []);

  const setLibraryView = useCallback((libraryView: LibraryViewMode) => {
    setSettings((prev) => ({ ...prev, libraryView }));
  }, []);

  const value = useMemo(
    () => ({ settings, setTheme, stepFontSize, stepLineHeight, setLibraryView }),
    [settings, setTheme, stepFontSize, stepLineHeight, setLibraryView],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
