import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';
import { useModalBehavior } from './useModalBehavior';
import styles from './BottomSheet.module.css';

interface BottomSheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

function SheetPanel({ title, onClose, children }: Omit<BottomSheetProps, 'open'>) {
  const panelRef = useModalBehavior(onClose);

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
      >
        <div className={styles.handle} aria-hidden="true" />
        <div className={styles.header}>
          <h3 className={styles.title}>{title}</h3>
          <Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Close">
            <X size={18} />
          </Button>
        </div>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}

export function BottomSheet({ open, ...props }: BottomSheetProps) {
  return open ? <SheetPanel {...props} /> : null;
}
