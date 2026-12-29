import type { HighlightColor } from '@/lib/db/types';
import { HIGHLIGHT_COLORS } from './colors';
import styles from './ColorPicker.module.css';

interface ColorPickerProps {
  value: HighlightColor;
  onChange: (color: HighlightColor) => void;
}

export function ColorPicker({ value, onChange }: ColorPickerProps) {
  return (
    <div className={styles.row} role="radiogroup" aria-label="Highlight color">
      {HIGHLIGHT_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          aria-label={c.label}
          title={c.label}
          className={`${styles.swatch} ${value === c.id ? styles.active : ''}`}
          style={{ backgroundColor: c.hex }}
          onClick={() => onChange(c.id)}
        />
      ))}
    </div>
  );
}
