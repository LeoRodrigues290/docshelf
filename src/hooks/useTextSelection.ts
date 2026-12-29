import { useEffect, useState, type RefObject } from 'react';
import { createAnchorFromOffsets } from '@/lib/anchoring/anchor';
import type { TextAnchor } from '@/lib/db/types';

export interface ActiveSelection {
  sectionId: string;
  anchor: TextAnchor;
  rect: DOMRect;
}

const MAX_SELECTION_LENGTH = 5_000;

export function useIsTouchDevice(): boolean {
  const [isTouch, setIsTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(pointer: coarse)');
    const handler = (e: MediaQueryListEvent) => setIsTouch(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  return isTouch;
}

function getOffsetsInContainer(
  container: HTMLElement,
  range: Range,
): { start: number; end: number; fullText: string } | null {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let total = 0;
  let start = -1;
  let end = -1;
  const parts: string[] = [];

  let current = walker.nextNode();
  while (current) {
    const text = current.nodeValue ?? '';
    if (current === range.startContainer) {
      start = total + range.startOffset;
    }
    if (current === range.endContainer) {
      end = total + range.endOffset;
    }
    parts.push(text);
    total += text.length;
    current = walker.nextNode();
  }

  if (start < 0 || end <= start) return null;
  return { start, end, fullText: parts.join('') };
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

    let timer: number | null = null;

    const evaluate = () => {
      const container = containerRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelection(null);
        return;
      }

      const range = sel.getRangeAt(0);
      if (
        !container.contains(range.startContainer) ||
        !container.contains(range.endContainer)
      ) {
        return;
      }

      const rawText = sel.toString();
      if (!rawText.trim() || rawText.length > MAX_SELECTION_LENGTH) {
        setSelection(null);
        return;
      }

      const offsets = getOffsetsInContainer(container, range);
      if (!offsets) {
        setSelection(null);
        return;
      }

      // Trim leading/trailing whitespace so anchors align tightly to visible words.
      const slice = offsets.fullText.slice(offsets.start, offsets.end);
      const lead = slice.length - slice.trimStart().length;
      const trail = slice.length - slice.trimEnd().length;
      const trimmedStart = offsets.start + lead;
      const trimmedEnd = offsets.end - trail;
      if (trimmedEnd <= trimmedStart) {
        setSelection(null);
        return;
      }

      const rects = range.getClientRects();
      const targetRect = rects.length > 0 ? rects[rects.length - 1]! : range.getBoundingClientRect();
      if (targetRect.width === 0 && targetRect.height === 0) {
        setSelection(null);
        return;
      }

      const anchor = createAnchorFromOffsets(offsets.fullText, trimmedStart, trimmedEnd);
      setSelection({ sectionId, anchor, rect: targetRect });
    };

    const handleSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(evaluate, 140);
    };

    const handleMouseUp = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(evaluate, 16);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [containerRef, sectionId, enabled]);

  const clearSelection = () => {
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  };

  return { selection, clearSelection };
}
