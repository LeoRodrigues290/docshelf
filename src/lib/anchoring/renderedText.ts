import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

export interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const TABLE_TAGS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr']);

// Mirrors what reaches the DOM: react-markdown prints raw HTML as literal text and drops the
// whitespace between table elements. Anchor offsets are only valid if both sides agree on this.
export function getRenderedValue(node: HastNode, parent: HastNode): string {
  if (typeof node.value !== 'string') return '';
  if (node.type === 'raw') return node.value;
  if (node.type !== 'text') return '';
  if (TABLE_TAGS.has(parent.tagName ?? '') && !/[^ \t\n\f\r]/.test(node.value)) return '';
  return node.value;
}

export function collectRenderedText(node: HastNode): string {
  let text = '';
  for (const child of node.children ?? []) {
    text += child.children ? collectRenderedText(child) : getRenderedValue(child, node);
  }
  return text;
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true });

export function markdownToRenderedText(markdown: string): string {
  return collectRenderedText(processor.runSync(processor.parse(markdown)) as HastNode);
}
