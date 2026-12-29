import { useEffect, useState, type FormEvent } from 'react';
import { flip, offset, shift, useFloating } from '@floating-ui/react';
import { Pencil, Trash2 } from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import type { Annotation, HighlightColor } from '@/lib/db/types';
import { ColorPicker } from './ColorPicker';
import styles from './HighlightPopover.module.css';

interface HighlightPopoverProps {
  annotation: Annotation | null;
  anchorEl: HTMLElement | null;
  isTouch: boolean;
  pinned: boolean;
  onPin: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onClose: () => void;
  onUpdate: (id: string, patch: { note: string; color: HighlightColor }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function HighlightPopover({
  annotation,
  anchorEl,
  isTouch,
  pinned,
  onPin,
  onMouseEnter,
  onMouseLeave,
  onClose,
  onUpdate,
  onDelete,
}: HighlightPopoverProps) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [color, setColor] = useState<HighlightColor>('yellow');
  const [busy, setBusy] = useState(false);

  const { refs, floatingStyles } = useFloating({
    placement: 'top',
    middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
  });

  useEffect(() => {
    refs.setReference(anchorEl);
  }, [anchorEl, refs]);

  const annotationId = annotation?.id;
  useEffect(() => {
    setEditing(false);
  }, [annotationId]);

  useEffect(() => {
    if (annotationId && pinned && !isTouch) refs.floating.current?.focus({ preventScroll: true });
  }, [annotationId, pinned, isTouch, refs.floating]);

  useEffect(() => {
    if (!annotation || !pinned || isTouch) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const floating = refs.floating.current;
      if (floating?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      onClose();
      anchorEl?.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [annotation, pinned, isTouch, anchorEl, refs.floating, onClose]);

  if (!annotation) return null;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onUpdate(annotation.id, { note: note.trim(), color });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await onDelete(annotation.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const content = editing ? (
    <form className={styles.form} onSubmit={(e) => void handleSave(e)}>
      <textarea
        className={styles.textarea}
        rows={3}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Write your note..."
        autoFocus={!isTouch}
      />
      <div className={styles.editFooter}>
        <ColorPicker value={color} onChange={setColor} />
        <div className={styles.actions}>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" disabled={busy}>
            Save
          </Button>
        </div>
      </div>
    </form>
  ) : (
    <div className={styles.view}>
      {isTouch ? (
        <blockquote className={styles.quote}>“{annotation.anchor.quote}”</blockquote>
      ) : null}
      <p className={styles.noteText}>
        {annotation.note || <span className={styles.emptyNote}>Highlight without note</span>}
      </p>
      <div className={styles.viewFooter}>
        <span className={styles.dot} data-color={annotation.color} />
        <div className={styles.actions}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onPin();
              setNote(annotation.note);
              setColor(annotation.color);
              setEditing(true);
            }}
            aria-label="Edit annotation"
          >
            <Pencil size={14} />
            <span>Edit</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleDelete()}
            disabled={busy}
            aria-label="Delete annotation"
          >
            <Trash2 size={14} />
            <span>Delete</span>
          </Button>
        </div>
      </div>
    </div>
  );

  if (isTouch) {
    return (
      <BottomSheet open title="Annotation" onClose={onClose}>
        {content}
      </BottomSheet>
    );
  }

  if (!anchorEl) return null;

  return (
    <div
      ref={refs.setFloating}
      style={floatingStyles}
      className={styles.tooltip}
      role="dialog"
      aria-label="Annotation details"
      tabIndex={-1}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {content}
    </div>
  );
}
