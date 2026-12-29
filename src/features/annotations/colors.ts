import type { HighlightColor } from '@/lib/db/types';

export const HIGHLIGHT_COLORS: { id: HighlightColor; label: string; hex: string }[] = [
  { id: 'yellow', label: 'Yellow', hex: '#F7E59A' },
  { id: 'green', label: 'Green', hex: '#B8E0B8' },
  { id: 'blue', label: 'Blue', hex: '#B8D8F0' },
  { id: 'pink', label: 'Pink', hex: '#F0C0D0' },
];
