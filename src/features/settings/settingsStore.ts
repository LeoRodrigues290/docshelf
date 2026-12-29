import {
  DEFAULT_SETTINGS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  type LibraryViewMode,
  type ReaderSettings,
  type ThemeMode,
} from './types';

const STORAGE_KEY = 'docshelf:settings:v1';

const THEME_META_COLOR: Record<ThemeMode, string> = {
  sepia: '#F5F0E6',
  dark: '#1E1E1E',
  light: '#FFFFFF',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'sepia' || value === 'dark' || value === 'light';
}

function isLibraryViewMode(value: unknown): value is LibraryViewMode {
  return value === 'grid' || value === 'list';
}

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_SETTINGS;
    const obj = parsed as Record<string, unknown>;
    return {
      theme: isThemeMode(obj.theme) ? obj.theme : DEFAULT_SETTINGS.theme,
      fontSize:
        typeof obj.fontSize === 'number' && Number.isFinite(obj.fontSize)
          ? clamp(Math.round(obj.fontSize), FONT_SIZE_MIN, FONT_SIZE_MAX)
          : DEFAULT_SETTINGS.fontSize,
      lineHeight:
        typeof obj.lineHeight === 'number' && Number.isFinite(obj.lineHeight)
          ? Number(clamp(obj.lineHeight, LINE_HEIGHT_MIN, LINE_HEIGHT_MAX).toFixed(2))
          : DEFAULT_SETTINGS.lineHeight,
      libraryView: isLibraryViewMode(obj.libraryView)
        ? obj.libraryView
        : DEFAULT_SETTINGS.libraryView,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private-mode write failures.
  }
}

export function applySettingsToDocument(settings: ReaderSettings): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.style.setProperty('--reader-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--reader-line-height', String(settings.lineHeight));

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = THEME_META_COLOR[settings.theme];
  }
}
