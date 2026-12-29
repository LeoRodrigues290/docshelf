import type { Annotation } from '@/lib/db/types';
import { resolveAnchor } from './anchor';
import { collectRenderedText, getRenderedValue, type HastNode } from './renderedText';

interface HighlightSpan {
  id: string;
  color: string;
  start: number;
  end: number;
}

function resolveSpans(fullText: string, annotations: Annotation[]): HighlightSpan[] {
  const resolved: HighlightSpan[] = [];
  for (const ann of annotations) {
    if (ann.deletedAt) continue;
    const match = resolveAnchor(fullText, ann.anchor);
    if (match && match.end > match.start) {
      resolved.push({ id: ann.id, color: ann.color, start: match.start, end: match.end });
    }
  }

  // Trim overlaps so each character belongs to a single <mark>.
  resolved.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: HighlightSpan[] = [];
  for (const span of resolved) {
    const prev = spans[spans.length - 1];
    if (!prev || span.start >= prev.end) {
      spans.push(span);
    } else if (span.end > prev.end) {
      spans.push({ ...span, start: prev.end });
    }
  }
  return spans;
}

export function createRehypeHighlightsPlugin(annotations: Annotation[]) {
  return function rehypeHighlights() {
    return function transform(tree: HastNode) {
      if (annotations.length === 0) return;
      const spans = resolveSpans(collectRenderedText(tree), annotations);
      if (spans.length === 0) return;

      const focusable = new Set<string>();
      let cursor = 0;

      function createMark(span: HighlightSpan, value: string): HastNode {
        // A highlight can be split across inline elements; only its first part is a tab stop.
        const isFirstPart = !focusable.has(span.id);
        focusable.add(span.id);
        return {
          type: 'element',
          tagName: 'mark',
          properties: {
            dataAnnotationId: span.id,
            dataColor: span.color,
            ...(isFirstPart ? { tabIndex: 0, role: 'button', ariaHasPopup: 'dialog' } : {}),
          },
          children: [{ type: 'text', value }],
        };
      }

      function splitText(value: string, nodeStart: number): HastNode[] {
        const nodeEnd = nodeStart + value.length;
        const parts: HastNode[] = [];
        let position = 0;
        for (const span of spans) {
          if (span.end <= nodeStart || span.start >= nodeEnd) continue;
          const start = Math.max(0, span.start - nodeStart);
          const end = Math.min(value.length, span.end - nodeStart);
          if (start > position) {
            parts.push({ type: 'text', value: value.slice(position, start) });
          }
          parts.push(createMark(span, value.slice(start, end)));
          position = end;
        }
        if (position < value.length) {
          parts.push({ type: 'text', value: value.slice(position) });
        }
        return parts;
      }

      function walk(node: HastNode): void {
        node.children = node.children?.flatMap((child) => {
          if (child.children) {
            walk(child);
            return [child];
          }
          const value = getRenderedValue(child, node);
          const nodeStart = cursor;
          cursor += value.length;
          return value && child.type === 'text' ? splitText(value, nodeStart) : [child];
        });
      }

      walk(tree);
    };
  };
}
