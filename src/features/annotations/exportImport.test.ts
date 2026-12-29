import { describe, it, expect, beforeEach } from 'vitest';
import {
  createAnnotation,
  createDocWithContent,
  deleteAnnotation,
  listAnnotationsByDoc,
} from '@/lib/db/repositories';
import { resetDBForTests } from '@/lib/db/schema';
import { exportAnnotationsPayload, importAnnotationsPayload } from './exportImport';

describe('annotations export/import JSON', () => {
  beforeEach(async () => {
    await resetDBForTests();
  });

  it('exports and re-imports annotations cleanly', async () => {
    const doc = await createDocWithContent({
      folderId: null,
      title: 'Design Doc',
      sourceType: 'md',
      originalName: 'design.md',
      originalSize: 100,
      sections: [{ title: 'Intro', markdown: 'System overview text.' }],
    });
    const secId = doc.sections[0]!.id;
    const ann = await createAnnotation({
      docId: doc.id,
      sectionId: secId,
      anchor: { start: 0, end: 6, quote: 'System', prefix: '', suffix: ' overview' },
      note: 'Original note',
      color: 'yellow',
    });

    const exported = await exportAnnotationsPayload();
    expect(exported.schemaVersion).toBe(1);
    expect(exported.annotations).toHaveLength(1);

    exported.annotations[0]!.note = 'Edited in export';
    exported.annotations.push({
      ...exported.annotations[0]!,
      id: 'new-imported-id',
      note: 'Second note',
      color: 'pink',
    });

    const summary = await importAnnotationsPayload(JSON.stringify(exported));
    expect(summary).toEqual({ imported: 1, updated: 1, skipped: 0 });

    const stored = await listAnnotationsByDoc(doc.id);
    expect(stored).toHaveLength(2);
    expect(stored.find((a) => a.id === ann.id)?.note).toBe('Edited in export');
  });

  it('restores a deleted annotation under a new id', async () => {
    const doc = await createDocWithContent({
      folderId: null,
      title: 'Notes',
      sourceType: 'md',
      originalName: 'notes.md',
      originalSize: 10,
      sections: [{ title: 'Notes', markdown: 'Some text.' }],
    });
    const deleted = await createAnnotation({
      docId: doc.id,
      sectionId: doc.sections[0]!.id,
      anchor: { start: 0, end: 4, quote: 'Some', prefix: '', suffix: ' text.' },
      note: 'Bring me back',
      color: 'green',
    });
    const backup = JSON.stringify(await exportAnnotationsPayload());
    await deleteAnnotation(deleted.id);

    expect(await importAnnotationsPayload(backup)).toEqual({ imported: 1, updated: 0, skipped: 0 });
    const [restored] = await listAnnotationsByDoc(doc.id);
    expect(restored?.note).toBe('Bring me back');
    expect(restored?.id).not.toBe(deleted.id);
  });

  it('rejects malformed payloads and skips invalid entries safely', async () => {
    await expect(importAnnotationsPayload('not json')).rejects.toThrow('Invalid JSON');
    await expect(importAnnotationsPayload('{"schemaVersion":99,"annotations":[]}')).rejects.toThrow(
      'Unsupported',
    );

    const summary = await importAnnotationsPayload(
      JSON.stringify({
        schemaVersion: 1,
        annotations: [{ id: 'bad', docId: 'missing-doc', color: 'yellow' }],
      }),
    );
    expect(summary).toEqual({ imported: 0, updated: 0, skipped: 1 });
  });
});
