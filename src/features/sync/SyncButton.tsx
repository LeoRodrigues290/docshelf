import type { ReactNode } from 'react';
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useSync, type SyncPhase } from './SyncContext';
import styles from './Sync.module.css';

const ICON_SIZE = 18;

const STATUS: Record<SyncPhase, { label: string; icon: ReactNode }> = {
  idle: { label: 'Sync library', icon: <Cloud size={ICON_SIZE} /> },
  syncing: {
    label: 'Syncing library',
    icon: <RefreshCw size={ICON_SIZE} className={styles.spinning} />,
  },
  synced: { label: 'Library synced. Sync again', icon: <Cloud size={ICON_SIZE} /> },
  offline: { label: 'Offline. Try to sync', icon: <CloudOff size={ICON_SIZE} /> },
  unavailable: { label: 'Working locally. Try to sync', icon: <CloudOff size={ICON_SIZE} /> },
  'signed-out': { label: 'Session expired. Sync library', icon: <CloudAlert size={ICON_SIZE} /> },
  failed: { label: 'Sync failed. Try again', icon: <CloudAlert size={ICON_SIZE} /> },
};

export function SyncButton() {
  const { phase, syncNow } = useSync();
  const { label, icon } = STATUS[phase];
  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      onClick={() => void syncNow()}
      disabled={phase === 'syncing'}
      aria-label={label}
      title={label}
    >
      {icon}
    </Button>
  );
}
