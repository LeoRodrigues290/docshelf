import { useCallback, useEffect, useState, type RefObject } from 'react';
import { createAnchorFromOffsets } from '@/lib/anchoring/anchor';
import { getSelectionOffsets } from '@/lib/anchoring/domSelection';
import type { TextAnchor } from '@/lib/db/types';

export interface ActiveSelection {
  sectionId: string;
  anchor: TextAnchor;
  rect: DOMRect;
}

const MAX_SELECTION_LENGTH = 5_000;
const SELECTION_CHANGE_DELAY_MS = 140;
const POINTER_UP_DELAY_MS = 16;

export function useIsTouchDevice(): boolean {
  const [isTouch, setIsTouch] = useState<boolean>(() => {
    if (typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isTouch;
}

function readSelection(container: HTMLElement | null, sectionId: string): ActiveSelection | null {
  const sel = window.getSelection();
  if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const range = sel.getRangeAt(0);
  const offsets = getSelectionOffsets(container, range);
  if (!offsets || offsets.end - offsets.start > MAX_SELECTION_LENGTH) return null;

  const visibleRects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
  const rect = visibleRects.at(-1) ?? range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  return {
    sectionId,
    anchor: createAnchorFromOffsets(offsets.fullText, offsets.start, offsets.end),
    rect,
  };
}

export function useTextSelection(
  containerRef: RefObject<HTMLElement | null>,
  sectionId: string | undefined,
  enabled: boolean,
): { selection: ActiveSelection | null; clearSelection: () => void } {
  const [selection, setSelection] = useState<ActiveSelection | null>(null);

  useEffect(() => {
    if (!enabled || !sectionId) {
      setSelection(null);
      return;
    }

    let timer: number | undefined;
    const evaluateAfter = (delay: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setSelection(readSelection(containerRef.current, sectionId));
      }, delay);
    };
    const handleSelectionChange = () => evaluateAfter(SELECTION_CHANGE_DELAY_MS);
    const handleMouseUp = () => evaluateAfter(POINTER_UP_DELAY_MS);

    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [containerRef, sectionId, enabled]);

  const clearSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }, []);

  return { selection, clearSelection };
}
