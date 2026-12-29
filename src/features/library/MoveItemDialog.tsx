import { useMemo, useState } from 'react';
import { Folder as FolderIcon, Home } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import type { Folder } from '@/lib/db/types';
import styles from './MoveItemDialog.module.css';

interface MoveItemDialogProps {
  open: boolean;
  itemName: string;
  itemKind: 'folder' | 'doc';
  itemId: string;
  currentParentId: string | null;
  allFolders: Folder[];
  onClose: () => void;
  onConfirm: (targetFolderId: string | null) => Promise<void>;
}

interface FolderOption {
  id: string | null;
  name: string;
  depth: number;
  disabled: boolean;
}

export function MoveItemDialog({
  open,
  itemName,
  itemKind,
  itemId,
  currentParentId,
  allFolders,
  onClose,
  onConfirm,
}: MoveItemDialogProps) {
  const [selected, setSelected] = useState<string | null>(currentParentId);
  const [busy, setBusy] = useState(false);

  const options = useMemo<FolderOption[]>(() => {
    const blocked = new Set<string>();
    if (itemKind === 'folder') {
      blocked.add(itemId);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of allFolders) {
          if (f.parentId && blocked.has(f.parentId) && !blocked.has(f.id)) {
            blocked.add(f.id);
            changed = true;
          }
        }
      }
    }

    const byParent = new Map<string | null, Folder[]>();
    for (const f of allFolders) {
      const list = byParent.get(f.parentId) ?? [];
      list.push(f);
      byParent.set(f.parentId, list);
    }

    const result: FolderOption[] = [
      { id: null, name: 'Library (Root)', depth: 0, disabled: false },
    ];

    function walk(parentId: string | null, depth: number) {
      const children = byParent.get(parentId) ?? [];
      children.sort((a, b) => a.name.localeCompare(b.name));
      for (const child of children) {
        result.push({
          id: child.id,
          name: child.name,
          depth,
          disabled: blocked.has(child.id),
        });
        walk(child.id, depth + 1);
      }
    }

    walk(null, 1);
    return result;
  }, [allFolders, itemId, itemKind]);

  const handleSubmit = async () => {
    setBusy(true);
    try {
      await onConfirm(selected);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      title={`Move "${itemName}"`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            disabled={busy || selected === currentParentId}
          >
            {busy ? 'Moving...' : 'Move here'}
          </Button>
        </>
      }
    >
      <div className={styles.list} role="listbox" aria-label="Destination folder">
        {options.map((opt) => {
          const isSelected = selected === opt.id;
          return (
            <button
              key={opt.id ?? '__root__'}
              type="button"
              role="option"
              aria-selected={isSelected}
              disabled={opt.disabled}
              className={`${styles.option} ${isSelected ? styles.selected : ''}`}
              style={{ paddingLeft: `${12 + opt.depth * 18}px` }}
              onClick={() => setSelected(opt.id)}
            >
              {opt.id === null ? <Home size={16} /> : <FolderIcon size={16} />}
              <span className={styles.label}>{opt.name}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}
