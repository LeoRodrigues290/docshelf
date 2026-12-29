import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MarkdownSection } from '@/features/reader/MarkdownSection';
import type { Annotation } from '@/lib/db/types';
import { createAnchorFromOffsets, reanchorSectionAnnotations, resolveAnchor } from './anchor';
import { createRehypeHighlightsPlugin } from './rehypeHighlights';

function makeAnn(partial: Partial<Annotation> & Pick<Annotation, 'anchor'>): Annotation {
  return {
    id: partial.id ?? 'ann-1',
    docId: 'doc-1',
    sectionId: 'sec-1',
    anchor: partial.anchor,
    note: partial.note ?? 'Note',
    color: partial.color ?? 'yellow',
    status: partial.status ?? 'anchored',
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('resilient text anchoring', () => {
  it('resolves exact offsets directly', () => {
    const text = 'Alpha beta gamma delta epsilon.';
    const anchor = createAnchorFromOffsets(text, 11, 16);
    expect(anchor.quote).toBe('gamma');
    expect(resolveAnchor(text, anchor)).toEqual({
      start: 11,
      end: 16,
      confidence: 'exact-offset',
    });
  });

  it('disambiguates duplicate quotes using prefix/suffix context after text insertion', () => {
    const original = 'First note: key term here. Second note: key term there.';
    const secondPos = original.lastIndexOf('key term');
    const anchor = createAnchorFromOffsets(original, secondPos, secondPos + 'key term'.length);

    const edited = 'Inserted preface paragraph. ' + original;
    const resolved = resolveAnchor(edited, anchor);
    expect(resolved?.confidence).toBe('quote-context');
    expect(edited.slice(resolved!.start, resolved!.end)).toBe('key term');
    expect(edited.slice(resolved!.end, resolved!.end + 6)).toBe(' there');
  });

  it('re-anchors across minor inline edits via fuzzy matching and marks removed passages orphaned', () => {
    const original =
      'Distributed consensus protocols tolerate partial network partitions reliably.';
    const start = original.indexOf('consensus protocols tolerate');
    const anchor = createAnchorFromOffsets(
      original,
      start,
      start + 'consensus protocols tolerate'.length,
    );

    const minorEdit =
      'Distributed consensus protocol tolerates partial network partitions reliably.';
    const updated = reanchorSectionAnnotations(minorEdit, [makeAnn({ anchor })]);
    expect(updated[0]!.status).toBe('anchored');

    const completelyDifferent = 'Unrelated short text.';
    const orphaned = reanchorSectionAnnotations(completelyDifferent, [makeAnn({ anchor })]);
    expect(orphaned[0]!.status).toBe('orphaned');
  });

  it('wraps highlights cleanly across inline formatting in rendered Markdown', () => {
    const md = 'Hello *emphasized world* today.';
    const plain = 'Hello emphasized world today.';
    const anchor = createAnchorFromOffsets(plain, 6, 22);
    const ann = makeAnn({ id: 'h-1', anchor, color: 'green' });

    const { container } = render(
      <MarkdownSection
        sectionId="sec-1"
        markdown={md}
        assetUrls={{}}
        rehypePlugins={[createRehypeHighlightsPlugin([ann])]}
      />,
    );

    const marks = container.querySelectorAll('mark[data-annotation-id="h-1"]');
    expect(marks.length).toBeGreaterThan(0);
    expect(marks[0]?.getAttribute('data-color')).toBe('green');
    expect(Array.from(marks, (m) => m.textContent).join('')).toBe('emphasized world');
  });
});
