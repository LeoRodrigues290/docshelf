import { describe, it, expect, beforeEach } from 'vitest';
import { resetDBForTests } from './schema';
import {
  createAnnotation,
  createDocWithContent,
  createFolder,
  deleteAnnotation,
  deleteFolder,
  getDoc,
  getDocSections,
  getFolderPath,
  getProgress,
  listAnnotationsByDoc,
  listDocs,
  listFolders,
  listOutbox,
  moveFolder,
  renameFolder,
  saveProgress,
  saveSectionMarkdown,
  updateAnnotation,
} from './repositories';

describe('IndexedDB repositories', () => {
  beforeEach(async () => {
    await resetDBForTests();
  });

  it('supports folder CRUD, breadcrumbs, and cycle prevention', async () => {
    const root = await createFolder('Books');
    const child = await createFolder('Technical', root.id);
    const grand = await createFolder('Systems', child.id);

    expect((await listFolders(null)).map((f) => f.name)).toEqual(['Books']);
    expect((await getFolderPath(grand.id)).map((f) => f.name)).toEqual([
      'Books',
      'Technical',
      'Systems',
    ]);

    const renamed = await renameFolder(child.id, 'Engineering');
    expect(renamed.name).toBe('Engineering');

    await expect(moveFolder(root.id, grand.id)).rejects.toThrow('descendant');
    await expect(moveFolder(root.id, root.id)).rejects.toThrow('itself');

    await moveFolder(grand.id, null);
    expect((await getFolderPath(grand.id)).map((f) => f.name)).toEqual(['Systems']);
  });

  it('cascades soft-deletes from folders to nested documents and annotations', async () => {
    const parent = await createFolder('Parent');
    const nested = await createFolder('Nested', parent.id);
    const doc = await createDocWithContent({
      folderId: nested.id,
      title: 'Guide',
      sourceType: 'md',
      originalName: 'guide.md',
      originalSize: 42,
      sections: [{ title: 'Intro', markdown: 'Hello world' }],
    });
    const ann = await createAnnotation({
      docId: doc.id,
      sectionId: doc.sections[0]!.id,
      anchor: { start: 0, end: 5, quote: 'Hello', prefix: '', suffix: ' world' },
      note: 'Greeting',
      color: 'yellow',
    });

    expect(await listAnnotationsByDoc(doc.id)).toHaveLength(1);
    expect(ann.color).toBe('yellow');

    await deleteFolder(parent.id);

    expect(await listFolders(null)).toHaveLength(0);
    expect(await listDocs(nested.id)).toHaveLength(0);
    expect(await getDoc(doc.id)).toBeUndefined();
    expect(await listAnnotationsByDoc(doc.id)).toHaveLength(0);
  });

  it('stores document sections, edits content version, annotations, progress, and outbox', async () => {
    const doc = await createDocWithContent({
      folderId: null,
      title: 'Architecture Notes',
      sourceType: 'md',
      originalName: 'arch.md',
      originalSize: 120,
      sections: [
        { title: 'Overview', markdown: '# Overview\n\nInitial text.' },
        { title: 'Details', markdown: '## Details\n\nMore text.' },
      ],
    });

    const sections = await getDocSections(doc.id);
    expect(sections).toHaveLength(2);
    expect(sections[0]!.order).toBe(0);

    const { doc: bumped } = await saveSectionMarkdown(
      doc.id,
      sections[0]!.id,
      '# Overview\n\nUpdated text.',
    );
    expect(bumped.contentVersion).toBe(2);

    const ann = await createAnnotation({
      docId: doc.id,
      sectionId: sections[0]!.id,
      anchor: { start: 0, end: 8, quote: 'Overview', prefix: '', suffix: '' },
      note: 'Check this',
      color: 'blue',
    });
    const edited = await updateAnnotation(ann.id, { note: 'Updated note', color: 'green' });
    expect(edited.note).toBe('Updated note');
    expect(edited.color).toBe('green');

    await deleteAnnotation(ann.id);
    expect(await listAnnotationsByDoc(doc.id)).toHaveLength(0);

    await saveProgress(doc.id, sections[1]!.id, 0.65);
    const prog = await getProgress(doc.id);
    expect(prog?.sectionId).toBe(sections[1]!.id);
    expect(prog?.offset).toBe(0.65);

    const outbox = await listOutbox();
    expect(outbox.length).toBeGreaterThan(0);
  });
});
