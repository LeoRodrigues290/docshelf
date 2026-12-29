import { useEffect, useRef, useState, type RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled):not([hidden]), select, textarea, [tabindex="0"]';

let openModals = 0;

function lockPageScroll(): () => void {
  openModals++;
  document.body.style.overflow = 'hidden';
  return () => {
    openModals--;
    if (openModals === 0) document.body.style.overflow = '';
  };
}

function keepFocusInside(e: KeyboardEvent, panel: HTMLElement): void {
  const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === panel)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Focus, keyboard and scroll handling shared by modal surfaces. Call it from a component that is
 * mounted only while the modal is open, and attach the ref to a panel with `tabIndex={-1}`.
 * An element marked with `data-autofocus` receives the initial focus.
 */
export function useModalBehavior(onClose: () => void): RefObject<HTMLDivElement | null> {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const [returnFocusTo] = useState(() => document.activeElement);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    (panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus();
    const unlockPageScroll = lockPageScroll();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'Tab') keepFocusInside(e, panel);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      unlockPageScroll();
      if (returnFocusTo instanceof HTMLElement) returnFocusTo.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);

  return panelRef;
}
