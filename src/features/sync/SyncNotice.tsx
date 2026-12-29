import { X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useSync, type SyncPhase } from './SyncContext';
import styles from './Sync.module.css';

const MESSAGES: Partial<Record<SyncPhase, string>> = {
  synced: 'Everything is synced.',
  offline: 'You are offline. Changes are saved on this device.',
  unavailable: 'Sync is not set up here. Changes stay on this device.',
  'signed-out': 'Your session expired. Sign in to keep syncing.',
  failed: 'Sync failed. Your changes are safe on this device.',
};

export function SyncNotice() {
  const { phase, failedItems, isNoticeVisible, dismissNotice, signIn } = useSync();
  const message =
    phase === 'synced' && failedItems > 0
      ? `Synced, except for ${failedItems} item${failedItems === 1 ? '' : 's'} too large to upload.`
      : MESSAGES[phase];

  return (
    <div className={styles.noticeRegion} role="status">
      {isNoticeVisible && message ? (
        <div className={styles.notice}>
          <span>{message}</span>
          {phase === 'signed-out' ? (
            <Button variant="primary" size="sm" onClick={signIn}>
              Sign in
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={dismissNotice}
            aria-label="Dismiss sync status"
          >
            <X size={16} />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
