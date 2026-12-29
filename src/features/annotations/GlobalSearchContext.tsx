import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { GlobalAnnotationsModal } from './GlobalAnnotationsModal';

const GlobalSearchContext = createContext<() => void>(() => undefined);

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      Boolean(target.closest('input, textarea, select, [role="dialog"]')))
  );
}

export function GlobalSearchProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      open();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  return (
    <GlobalSearchContext.Provider value={open}>
      {children}
      <GlobalAnnotationsModal open={isOpen} onClose={close} />
    </GlobalSearchContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOpenGlobalSearch(): () => void {
  return useContext(GlobalSearchContext);
}
