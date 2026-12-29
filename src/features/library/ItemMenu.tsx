import { useEffect, useRef, useState } from 'react';
import { MoreVertical, Pencil, FolderInput, Trash2, FileEdit } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import styles from './ItemMenu.module.css';

interface ItemMenuProps {
  label: string;
  onRename: () => void;
  onMove: () => void;
  onDelete: () => void;
  onEdit?: () => void;
}

export function ItemMenu({ label, onRename, onMove, onDelete, onEdit }: ItemMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div
      className={styles.wrapper}
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        aria-label={`Actions for ${label}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        <MoreVertical size={17} />
      </Button>

      {open ? (
        <div className={styles.menu} role="menu">
          {onEdit ? (
            <button
              type="button"
              role="menuitem"
              className={styles.item}
              onClick={() => {
                setOpen(false);
                onEdit();
              }}
            >
              <FileEdit size={15} />
              <span>Edit Markdown</span>
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              setOpen(false);
              onRename();
            }}
          >
            <Pencil size={15} />
            <span>Rename</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              setOpen(false);
              onMove();
            }}
          >
            <FolderInput size={15} />
            <span>Move to...</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${styles.item} ${styles.danger}`}
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            <Trash2 size={15} />
            <span>Delete</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
