export type ThemeMode = 'sepia' | 'dark' | 'light';
export type LibraryViewMode = 'grid' | 'list';

export interface ReaderSettings {
  theme: ThemeMode;
  fontSize: number;
  lineHeight: number;
  libraryView: LibraryViewMode;
}

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'sepia',
  fontSize: 18,
  lineHeight: 1.7,
  libraryView: 'grid',
};

export const FONT_SIZE_MIN = 14;
export const FONT_SIZE_MAX = 26;
export const LINE_HEIGHT_MIN = 1.3;
export const LINE_HEIGHT_MAX = 2.2;
