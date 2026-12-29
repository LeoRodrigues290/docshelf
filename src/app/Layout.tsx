import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BookOpen,
  Minus,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Moon,
  BookMarked,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useOpenGlobalSearch } from '@/features/annotations/GlobalSearchContext';
import { useSettings } from '@/features/settings/SettingsContext';
import {
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN,
  type ThemeMode,
} from '@/features/settings/types';
import { SyncButton } from '@/features/sync/SyncButton';
import styles from './Layout.module.css';

interface LayoutProps {
  children: ReactNode;
  headerActions?: ReactNode;
}

const THEMES: { id: ThemeMode; label: string; icon: ReactNode }[] = [
  { id: 'sepia', label: 'Sepia', icon: <BookMarked size={15} /> },
  { id: 'dark', label: 'Dark', icon: <Moon size={15} /> },
  { id: 'light', label: 'Light', icon: <Sun size={15} /> },
];

export function Layout({ children, headerActions }: LayoutProps) {
  const { settings, setTheme, stepFontSize, stepLineHeight } = useSettings();
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const openSearch = useOpenGlobalSearch();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.left}>
            <Link to="/" className={styles.brand}>
              <BookOpen size={20} />
              <span className={headerActions ? styles.brandNameCollapsible : undefined}>
                DocShelf
              </span>
            </Link>
          </div>

          <div className={styles.right}>
            {headerActions}

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={openSearch}
              aria-label="Search annotations"
              title="Search annotations"
            >
              <Search size={18} />
            </Button>

            <SyncButton />

            <div className={styles.themeGroup} role="group" aria-label="Color theme">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`${styles.themeBtn} ${settings.theme === t.id ? styles.themeBtnActive : ''}`}
                  onClick={() => setTheme(t.id)}
                  aria-pressed={settings.theme === t.id}
                  title={`${t.label} theme`}
                >
                  {t.icon}
                  <span className={styles.themeLabel}>{t.label}</span>
                </button>
              ))}
            </div>

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => setAppearanceOpen(true)}
              aria-label="Reading typography settings"
              title="Typography & theme"
            >
              <SlidersHorizontal size={18} />
            </Button>
          </div>
        </div>
      </header>

      <main className={styles.main}>{children}</main>

      <Dialog
        open={appearanceOpen}
        title="Appearance"
        onClose={() => setAppearanceOpen(false)}
        maxWidth={380}
      >
        <div className={styles.settingsStack}>
          <div className={styles.settingRow}>
            <span className={styles.settingLabel}>Theme</span>
            <div className={styles.segment}>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`${styles.segmentBtn} ${settings.theme === t.id ? styles.segmentActive : ''}`}
                  onClick={() => setTheme(t.id)}
                  aria-pressed={settings.theme === t.id}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.settingRow}>
            <span className={styles.settingLabel}>Font size</span>
            <div className={styles.stepper}>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => stepFontSize(-1)}
                disabled={settings.fontSize <= FONT_SIZE_MIN}
                aria-label="Decrease font size"
              >
                <Minus size={15} />
              </Button>
              <span className={styles.stepperValue}>{settings.fontSize}px</span>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => stepFontSize(1)}
                disabled={settings.fontSize >= FONT_SIZE_MAX}
                aria-label="Increase font size"
              >
                <Plus size={15} />
              </Button>
            </div>
          </div>

          <div className={styles.settingRow}>
            <span className={styles.settingLabel}>Line height</span>
            <div className={styles.stepper}>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => stepLineHeight(-0.1)}
                disabled={settings.lineHeight <= LINE_HEIGHT_MIN}
                aria-label="Decrease line height"
              >
                <Minus size={15} />
              </Button>
              <span className={styles.stepperValue}>{settings.lineHeight.toFixed(1)}</span>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => stepLineHeight(0.1)}
                disabled={settings.lineHeight >= LINE_HEIGHT_MAX}
                aria-label="Increase line height"
              >
                <Plus size={15} />
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
