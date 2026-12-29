import { useEffect, useState, type FormEvent } from 'react';
import { flip, offset, shift, useFloating } from '@floating-ui/react';
import { Pencil, X } from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import type { ActiveSelection } from '@/hooks/useTextSelection';
import type { HighlightColor, TextAnchor } from '@/lib/db/types';
import { ColorPicker } from './ColorPicker';
import { HIGHLIGHT_COLORS } from './colors';
import styles from './SelectionToolbar.module.css';

interface SelectionToolbarProps {
  selection: ActiveSelection | null;
  isTouch: boolean;
  onSave: (anchor: TextAnchor, note: string, color: HighlightColor) => Promise<void>;
  onDismiss: () => void;
}

export function SelectionToolbar({ selection, isTouch, onSave, onDismiss }: SelectionToolbarProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftAnchor, setDraftAnchor] = useState<TextAnchor | null>(null);
  const [draftRect, setDraftRect] = useState<DOMRect | null>(null);
  const [note, setNote] = useState('');
  const [color, setColor] = useState<HighlightColor>('yellow');
  const [saving, setSaving] = useState(false);

  const activeRect = composerOpen ? draftRect : (selection?.rect ?? null);

  const { refs, floatingStyles } = useFloating({
    placement: composerOpen ? 'bottom-start' : 'top-end',
    middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
  });

  useEffect(() => {
    if (!activeRect) return;
    refs.setPositionReference({
      getBoundingClientRect: () => activeRect,
    });
  }, [activeRect, refs]);

  useEffect(() => {
    if (!composerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setComposerOpen(false);
        setDraftAnchor(null);
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [composerOpen, onDismiss]);

  const openComposer = (initialColor: HighlightColor = color) => {
    if (!selection) return;
    setDraftAnchor(selection.anchor);
    setDraftRect(selection.rect);
    setColor(initialColor);
    setNote('');
    setComposerOpen(true);
  };

  const quickHighlight = async (pickedColor: HighlightColor) => {
    if (!selection) return;
    setSaving(true);
    try {
      await onSave(selection.anchor, '', pickedColor);
      onDismiss();
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draftAnchor) return;
    setSaving(true);
    try {
      await onSave(draftAnchor, note.trim(), color);
      setComposerOpen(false);
      setDraftAnchor(null);
      setNote('');
      onDismiss();
    } finally {
      setSaving(false);
    }
  };

  const closeComposer = () => {
    setComposerOpen(false);
    setDraftAnchor(null);
    onDismiss();
  };

  const composerForm = draftAnchor ? (
    <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
      <blockquote className={styles.quote}>
        “
        {draftAnchor.quote.length > 160 ? `${draftAnchor.quote.slice(0, 160)}…` : draftAnchor.quote}
        ”
      </blockquote>
      <textarea
        className={styles.textarea}
        rows={3}
        placeholder="Add an annotation note..."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        autoFocus={!isTouch}
      />
      <div className={styles.formFooter}>
        <ColorPicker value={color} onChange={setColor} />
        <div className={styles.formButtons}>
          <Button variant="ghost" size="sm" onClick={closeComposer} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </div>
    </form>
  ) : null;

  if (isTouch) {
    return (
      <>
        {selection && !composerOpen ? (
          <div
            className={styles.mobileBar}
            role="toolbar"
            aria-label="Selection actions"
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className={styles.mobileSwatches}>
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={styles.mobileSwatch}
                  data-color={c.id}
                  aria-label={`Highlight ${c.label}`}
                  disabled={saving}
                  onClick={() => void quickHighlight(c.id)}
                />
              ))}
            </div>
            <Button variant="primary" size="sm" onClick={() => openComposer('yellow')}>
              <Pencil size={15} />
              <span>Annotate</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={onDismiss}
              aria-label="Cancel selection"
            >
              <X size={18} />
            </Button>
          </div>
        ) : null}

        <BottomSheet open={composerOpen} title="New Annotation" onClose={closeComposer}>
          {composerForm}
        </BottomSheet>
      </>
    );
  }

  if (composerOpen && draftRect) {
    return (
      <div
        ref={refs.setFloating}
        style={floatingStyles}
        className={styles.popover}
        role="dialog"
        aria-label="New annotation"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {composerForm}
      </div>
    );
  }

  if (!selection) return null;

  return (
    <div
      ref={refs.setFloating}
      style={floatingStyles}
      className={styles.pencilWrap}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className={styles.pencilBtn}
        onClick={() => openComposer('yellow')}
        aria-label="Annotate selected text"
        title="Annotate selection"
      >
        <Pencil size={16} />
      </button>
    </div>
  );
}
