import { describe, it, expect, beforeEach } from 'vitest';
import { markdownToRenderedText } from '@/lib/anchoring/renderedText';
import { reanchorSectionAnnotations } from '@/lib/anchoring/anchor';
import {
  bulkUpdateAnnotations,
  createAnnotation,
  createDocWithContent,
  getDoc,
  listAnnotationsByDoc,
  saveSectionMarkdown,
} from '@/lib/db/repositories';
import { resetDBForTests } from '@/lib/db/schema';

describe('editor markdown save and re-anchoring workflow', () => {
  beforeEach(async () => {
    await resetDBForTests();
  });

  it('re-anchors surviving highlights and marks deleted passages orphaned after editing', async () => {
    const originalMd =
      '# Chapter\n\nKeep this **important clause** intact. Remove this old sentence.';
    const doc = await createDocWithContent({
      folderId: null,
      title: 'Contract',
      sourceType: 'md',
      originalName: 'contract.md',
      originalSize: originalMd.length,
      sections: [{ title: 'Chapter', markdown: originalMd }],
    });
    const sectionId = doc.sections[0]!.id;
    const origPlain = markdownToRenderedText(originalMd);

    const keepStart = origPlain.indexOf('important clause');
    const annKeep = await createAnnotation({
      docId: doc.id,
      sectionId,
      anchor: {
        start: keepStart,
        end: keepStart + 'important clause'.length,
        quote: 'important clause',
        prefix: origPlain.slice(Math.max(0, keepStart - 20), keepStart),
        suffix: origPlain.slice(keepStart + 'important clause'.length, keepStart + 40),
      },
      note: 'Still valid',
      color: 'yellow',
    });

    const delStart = origPlain.indexOf('old sentence');
    const annDrop = await createAnnotation({
      docId: doc.id,
      sectionId,
      anchor: {
        start: delStart,
        end: delStart + 'old sentence'.length,
        quote: 'old sentence',
        prefix: origPlain.slice(Math.max(0, delStart - 20), delStart),
        suffix: '',
      },
      note: 'Removed text',
      color: 'pink',
    });

    const editedMd =
      '# Chapter\n\nAdded new opening paragraph.\n\nKeep this **important clause** intact.';
    await saveSectionMarkdown(doc.id, sectionId, editedMd);

    const editedPlain = markdownToRenderedText(editedMd);
    const reanchored = reanchorSectionAnnotations(editedPlain, [annKeep, annDrop]);
    await bulkUpdateAnnotations(reanchored);

    const updatedDoc = await getDoc(doc.id);
    expect(updatedDoc?.contentVersion).toBe(2);

    const stored = await listAnnotationsByDoc(doc.id);
    const kept = stored.find((a) => a.id === annKeep.id);
    const dropped = stored.find((a) => a.id === annDrop.id);
    expect(kept?.status).toBe('anchored');
    expect(editedPlain.slice(kept!.anchor.start, kept!.anchor.end)).toBe('important clause');
    expect(dropped?.status).toBe('orphaned');
  });
});
