import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { subscribeToLocalChanges } from '@/lib/db/changes';
import { signInUrl, SyncError, type SyncFailure } from '@/lib/sync/api';
import { runSync } from '@/lib/sync/syncClient';

export type SyncPhase = 'idle' | 'syncing' | 'synced' | SyncFailure;

interface SyncContextValue {
  phase: SyncPhase;
  /** Records or files the server refused during the last sync. */
  failedItems: number;
  /** Increments whenever changes from another device were merged locally. */
  revision: number;
  isNoticeVisible: boolean;
  syncNow: () => Promise<void>;
  dismissNotice: () => void;
  signIn: () => void;
}

const LOCAL_CHANGE_DELAY_MS = 3_000;
const MIN_RESUME_INTERVAL_MS = 30_000;
const NOTICE_DURATION_MS = 4_000;

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<SyncPhase>('idle');
  const [failedItems, setFailedItems] = useState(0);
  const [revision, setRevision] = useState(0);
  const [isNoticeVisible, setIsNoticeVisible] = useState(false);
  const lastRunAt = useRef(0);
  // Automatic syncs stop when they cannot succeed without the user doing something.
  const isAutomaticPaused = useRef(false);

  const sync = useCallback(async (): Promise<SyncPhase> => {
    lastRunAt.current = Date.now();
    setPhase('syncing');
    let outcome: SyncPhase = 'synced';
    try {
      const result = await runSync();
      setFailedItems(result.failed);
      if (result.pulled > 0) setRevision((n) => n + 1);
    } catch (err) {
      outcome = err instanceof SyncError ? err.kind : 'failed';
      setRevision((n) => n + 1);
    }
    isAutomaticPaused.current = outcome === 'signed-out' || outcome === 'unavailable';
    setPhase(outcome);
    return outcome;
  }, []);

  const syncNow = useCallback(async () => {
    setIsNoticeVisible(false);
    await sync();
    setIsNoticeVisible(true);
  }, [sync]);

  useEffect(() => {
    let changeTimer: number | undefined;

    const syncAutomatically = () => {
      window.clearTimeout(changeTimer);
      if (isAutomaticPaused.current) return;
      if (navigator.onLine === false) {
        setPhase('offline');
        return;
      }
      void sync().then((outcome) => {
        if (outcome === 'signed-out') setIsNoticeVisible(true);
      });
    };
    const handleLocalChange = () => {
      window.clearTimeout(changeTimer);
      changeTimer = window.setTimeout(syncAutomatically, LOCAL_CHANGE_DELAY_MS);
    };
    const handleVisibility = () => {
      const isResuming = document.visibilityState === 'visible';
      if (isResuming && Date.now() - lastRunAt.current < MIN_RESUME_INTERVAL_MS) return;
      syncAutomatically();
    };

    syncAutomatically();
    const unsubscribe = subscribeToLocalChanges(handleLocalChange);
    window.addEventListener('online', syncAutomatically);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearTimeout(changeTimer);
      unsubscribe();
      window.removeEventListener('online', syncAutomatically);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sync]);

  useEffect(() => {
    if (!isNoticeVisible || phase === 'signed-out') return;
    const timer = window.setTimeout(() => setIsNoticeVisible(false), NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isNoticeVisible, phase]);

  const value = useMemo<SyncContextValue>(
    () => ({
      phase,
      failedItems,
      revision,
      isNoticeVisible,
      syncNow,
      dismissNotice: () => setIsNoticeVisible(false),
      signIn: () => {
        const { pathname, search } = window.location;
        window.location.assign(signInUrl(pathname + search));
      },
    }),
    [phase, failedItems, revision, isNoticeVisible, syncNow],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used within SyncProvider');
  return ctx;
}
