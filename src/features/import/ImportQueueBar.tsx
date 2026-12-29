import { X, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { ImportStatus } from './fileIntake';
import styles from './ImportQueueBar.module.css';

interface ImportQueueBarProps {
  status: ImportStatus | null;
  onDismiss: () => void;
}

export function ImportQueueBar({ status, onDismiss }: ImportQueueBarProps) {
  if (!status) return null;

  const pct = Math.round(status.fraction * 100);
  const hasIssues = status.errors.length > 0 || status.warnings.length > 0;

  return (
    <div className={styles.bar} role="status" aria-live="polite">
      <div className={styles.top}>
        <div className={styles.titleRow}>
          {!status.done ? (
            <Loader2 size={16} className={styles.spinner} />
          ) : hasIssues ? (
            <AlertTriangle size={16} className={styles.warnIcon} />
          ) : (
            <CheckCircle2 size={16} className={styles.okIcon} />
          )}
          <span className={styles.summary}>
            {status.done
              ? `Imported ${status.completed - status.errors.length} of ${status.total} file${status.total === 1 ? '' : 's'}`
              : `Importing ${status.completed + 1} of ${status.total}: ${status.currentFile}`}
          </span>
          {!status.done && status.stage ? (
            <span className={styles.stage}>({status.stage})</span>
          ) : null}
        </div>
        {status.done ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onDismiss}
            aria-label="Dismiss import status"
          >
            <X size={16} />
          </Button>
        ) : null}
      </div>

      {!status.done ? (
        <div className={styles.track} aria-hidden="true">
          <div className={styles.fill} style={{ width: `${pct}%` }} />
        </div>
      ) : null}

      {status.errors.length > 0 ? (
        <ul className={styles.messages}>
          {status.errors.map((err, idx) => (
            <li key={idx} className={styles.errorItem}>
              {err}
            </li>
          ))}
        </ul>
      ) : null}

      {status.warnings.length > 0 ? (
        <ul className={styles.messages}>
          {status.warnings.map((w, idx) => (
            <li key={idx} className={styles.warnItem}>
              {w}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
