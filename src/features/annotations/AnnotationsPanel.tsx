import { useMemo, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Annotation, SectionMeta } from '@/lib/db/types';
import styles from './AnnotationsPanel.module.css';

interface AnnotationsPanelProps {
  open: boolean;
  annotations: Annotation[];
  sections: SectionMeta[];
  onClose: () => void;
  onJump: (annotation: Annotation) => void;
  onDelete: (id: string) => Promise<void>;
}

export function AnnotationsPanel({
  open,
  annotations,
  sections,
  onClose,
  onJump,
  onDelete,
}: AnnotationsPanelProps) {
  const [filter, setFilter] = useState('');

  const sectionTitleMap = useMemo(
    () => new Map(sections.map((s) => [s.id, s.title])),
    [sections],
  );

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return annotations;
    return annotations.filter(
      (a) =>
        a.note.toLowerCase().includes(q) || a.anchor.quote.toLowerCase().includes(q),
    );
  }, [annotations, filter]);

  if (!open) return null;

  return (
    <aside className={styles.panel} aria-label="Document annotations">
      <div className={styles.header}>
        <h2 className={styles.title}>Annotations ({annotations.length})</h2>
        <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Close annotations panel">
          <X size={16} />
        </Button>
      </div>

      <input
        type="search"
        className={styles.search}
        placeholder="Filter notes..."
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        aria-label="Filter document annotations"
      />

      {filtered.length === 0 ? (
        <p className={styles.empty}>
          {annotations.length === 0
            ? 'Select text in the document to create an annotation.'
            : 'No matching annotations.'}
        </p>
      ) : (
        <ul className={styles.list}>
          {filtered.map((ann) => (
            <li key={ann.id} className={styles.card}>
              <button
                type="button"
                className={styles.cardBtn}
                onClick={() => onJump(ann)}
              >
                <div className={styles.cardTop}>
                  <span className={styles.colorBar} data-color={ann.color} />
                  <span className={styles.sectionLabel}>
                    {sectionTitleMap.get(ann.sectionId) ?? 'Section'}
                  </span>
                  {ann.status === 'orphaned' ? (
                    <span className={styles.orphanBadge}>Detached</span>
                  ) : null}
                </div>
                <p className={styles.quote}>“{ann.anchor.quote}”</p>
                {ann.note ? <p className={styles.note}>{ann.note}</p> : null}
              </button>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                className={styles.deleteBtn}
                onClick={() => void onDelete(ann.id)}
                aria-label="Delete annotation"
              >
                <Trash2 size={14} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
