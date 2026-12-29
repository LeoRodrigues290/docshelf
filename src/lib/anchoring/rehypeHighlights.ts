import type { Annotation } from '@/lib/db/types';
import { resolveAnchor } from './anchor';

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

interface ResolvedSpan {
  id: string;
  color: string;
  start: number;
  end: number;
}

const SKIP_TAGS = new Set(['script', 'style', 'code', 'pre']);

function collectText(node: HastNode, parts: string[]): void {
  if (node.type === 'text' && typeof node.value === 'string') {
    parts.push(node.value);
    return;
  }
  if (node.children) {
    for (const child of node.children) {
      collectText(child, parts);
    }
  }
}

export function createRehypeHighlightsPlugin(annotations: Annotation[]) {
  return function rehypeHighlights() {
    return function transform(tree: HastNode) {
      if (!annotations.length) return;

      const textParts: string[] = [];
      collectText(tree, textParts);
      const fullText = textParts.join('');
      if (!fullText) return;

      const resolved: ResolvedSpan[] = [];
      for (const ann of annotations) {
        if (ann.deletedAt) continue;
        const match = resolveAnchor(fullText, ann.anchor);
        if (match && match.end > match.start) {
          resolved.push({
            id: ann.id,
            color: ann.color,
            start: match.start,
            end: match.end,
          });
        }
      }

      if (resolved.length === 0) return;

      // Sort spans and trim overlaps so each character maps cleanly to one <mark>.
      resolved.sort((a, b) => a.start - b.start || b.end - a.end);
      const spans: ResolvedSpan[] = [];
      for (const span of resolved) {
        const prev = spans[spans.length - 1];
        if (!prev || span.start >= prev.end) {
          spans.push(span);
        } else if (span.end > prev.end) {
          spans.push({ ...span, start: prev.end });
        }
      }

      let cursor = 0;

      function walk(node: HastNode, insideSkip: boolean): void {
        if (!node.children) return;
        const nextChildren: HastNode[] = [];

        for (const child of node.children) {
          if (child.type === 'text' && typeof child.value === 'string') {
            const len = child.value.length;
            const nodeStart = cursor;
            const nodeEnd = cursor + len;
            cursor = nodeEnd;

            if (insideSkip || len === 0) {
              nextChildren.push(child);
              continue;
            }

            const overlapping = spans.filter((s) => s.start < nodeEnd && s.end > nodeStart);
            if (overlapping.length === 0) {
              nextChildren.push(child);
              continue;
            }

            let localPos = 0;
            for (const span of overlapping) {
              const segStart = Math.max(0, span.start - nodeStart);
              const segEnd = Math.min(len, span.end - nodeStart);

              if (segStart > localPos) {
                nextChildren.push({
                  type: 'text',
                  value: child.value.slice(localPos, segStart),
                });
              }
              if (segEnd > segStart) {
                nextChildren.push({
                  type: 'element',
                  tagName: 'mark',
                  properties: {
                    dataAnnotationId: span.id,
                    dataColor: span.color,
                    tabIndex: 0,
                  },
                  children: [
                    {
                      type: 'text',
                      value: child.value.slice(segStart, segEnd),
                    },
                  ],
                });
              }
              localPos = Math.max(localPos, segEnd);
            }

            if (localPos < len) {
              nextChildren.push({
                type: 'text',
                value: child.value.slice(localPos),
              });
            }
          } else if (child.type === 'element') {
            const shouldSkip = insideSkip || SKIP_TAGS.has(child.tagName ?? '');
            walk(child, shouldSkip);
            nextChildren.push(child);
          } else {
            walk(child, insideSkip);
            nextChildren.push(child);
          }
        }

        node.children = nextChildren;
      }

      walk(tree, false);
    };
  };
}
