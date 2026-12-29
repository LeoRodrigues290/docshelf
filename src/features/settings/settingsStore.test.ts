import { describe, it, expect, beforeEach } from 'vitest';
import {
  applySettingsToDocument,
  loadSettings,
  saveSettings,
} from './settingsStore';
import { DEFAULT_SETTINGS } from './types';

describe('settingsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('returns defaults when storage is empty', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists and clamps valid settings', () => {
    saveSettings({ theme: 'dark', fontSize: 22, lineHeight: 1.9, libraryView: 'list' });
    expect(loadSettings()).toEqual({
      theme: 'dark',
      fontSize: 22,
      lineHeight: 1.9,
      libraryView: 'list',
    });
  });

  it('recovers gracefully from malformed storage values', () => {
    localStorage.setItem(
      'docshelf:settings:v1',
      JSON.stringify({ theme: 'neon', fontSize: 999, lineHeight: 0.2, libraryView: 'cards' }),
    );
    expect(loadSettings()).toEqual({
      theme: 'sepia',
      fontSize: 26,
      lineHeight: 1.3,
      libraryView: 'grid',
    });
  });

  it('applies theme and typography CSS variables to document root', () => {
    applySettingsToDocument({ theme: 'dark', fontSize: 20, lineHeight: 1.8, libraryView: 'grid' });
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.style.getPropertyValue('--reader-font-size')).toBe('20px');
    expect(document.documentElement.style.getPropertyValue('--reader-line-height')).toBe('1.8');
  });
});
