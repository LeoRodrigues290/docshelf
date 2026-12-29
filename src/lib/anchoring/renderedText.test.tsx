import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownSection } from '@/features/reader/MarkdownSection';
import type { Annotation } from '@/lib/db/types';
import { createAnchorFromOffsets } from './anchor';
import { getSelectionOffsets } from './domSelection';
import { createRehypeHighlightsPlugin } from './rehypeHighlights';
import { markdownToRenderedText } from './renderedText';

const SAMPLE = `# Title with *emphasis*

First paragraph with \`inline code\`, a [link](https://example.com) and <kbd>raw html</kbd>.

- one
- two
  1. nested

| Key | Value |
| --- | --- |
| Alpha | 1 |
| Beta | 2 |

\`\`\`ts
const answer = 42;
\`\`\`

> Quoted text[^1]

Last paragraph.

[^1]: A footnote.
`;

function renderSection(markdown: string, annotations: Annotation[] = []) {
  const { container } = render(
    <MarkdownSection
      sectionId="sec"
      markdown={markdown}
      rehypePlugins={[createRehypeHighlightsPlugin(annotations)]}
    />,
  );
  return container.querySelector('article')!;
}

function annotate(markdown: string, quote: string): Annotation {
  const text = markdownToRenderedText(markdown);
  const start = text.indexOf(quote);
  return {
    id: 'ann',
    docId: 'doc',
    sectionId: 'sec',
    anchor: createAnchorFromOffsets(text, start, start + quote.length),
    note: '',
    color: 'yellow',
    status: 'anchored',
    createdAt: 1,
    updatedAt: 1,
  };
}

function markedText(root: HTMLElement): string {
  return Array.from(root.querySelectorAll('mark'), (m) => m.textContent).join('');
}

describe('markdownToRenderedText', () => {
  it('matches the text the reader puts in the DOM', () => {
    expect(markdownToRenderedText(SAMPLE)).toBe(renderSection(SAMPLE).textContent);
  });
});

describe('highlight rendering', () => {
  it.each(['Alpha', 'Alpha1Beta2', 'code, a link', 'answer = 42', 'Last paragraph.'])(
    'marks "%s" without changing the rendered text',
    (quote) => {
      const root = renderSection(SAMPLE, [annotate(SAMPLE, quote)]);
      expect(markedText(root)).toBe(quote);
      expect(root.textContent).toBe(markdownToRenderedText(SAMPLE));
    },
  );

  it('exposes one keyboard stop per highlight even when it spans several elements', () => {
    const root = renderSection(SAMPLE, [annotate(SAMPLE, 'code, a link')]);
    expect(root.querySelectorAll('mark').length).toBeGreaterThan(1);
    expect(root.querySelectorAll('mark[tabindex="0"]')).toHaveLength(1);
  });
});

describe('getSelectionOffsets', () => {
  function setup() {
    const host = document.createElement('div');
    host.innerHTML =
      '<article><p>First one.</p>\n<p>Second <em>two</em>.</p></article><nav>Next</nav>';
    const article = host.querySelector('article')!;
    const [first, second] = Array.from(article.querySelectorAll('p'));
    return { article, first: first!, second: second!, nav: host.querySelector('nav')! };
  }

  function select(from: [Node, number], to: [Node, number]) {
    const range = document.createRange();
    range.setStart(...from);
    range.setEnd(...to);
    return range;
  }

  function quote(container: HTMLElement, range: Range) {
    const offsets = getSelectionOffsets(container, range);
    return offsets && offsets.fullText.slice(offsets.start, offsets.end);
  }

  it('reads plain text node ranges', () => {
    const { article, first } = setup();
    expect(quote(article, select([first.firstChild!, 0], [first.firstChild!, 5]))).toBe('First');
  });

  it('reads ranges anchored on elements, as produced by a triple click', () => {
    const { article, first, second } = setup();
    expect(quote(article, select([first, 0], [second, 0]))).toBe('First one.');
  });

  it('clamps a range that ends past the container', () => {
    const { article, second, nav } = setup();
    expect(quote(article, select([second.firstChild!, 0], [nav, 0]))).toBe('Second two.');
  });

  it('ignores ranges outside the container and blank selections', () => {
    const { article, first, second, nav } = setup();
    expect(getSelectionOffsets(article, select([nav, 0], [nav, 1]))).toBeNull();
    expect(getSelectionOffsets(article, select([first, 1], [second, 0]))).toBeNull();
  });
});
