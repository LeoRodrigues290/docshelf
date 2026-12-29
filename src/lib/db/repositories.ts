import type { IDBPTransaction, StoreNames } from 'idb';
import { originalBlobKey } from './blobKeys';
import { notifyLocalChange } from './changes';
import { createId, sanitizeName } from './id';
import { getDB, type DocShelfDB } from './schema';
import type {
  Annotation,
  AnnotationStatus,
  Doc,
  Folder,
  HighlightColor,
  OutboxEntry,
  ReadingProgress,
  Section,
  SectionMeta,
  SourceType,
  StoredBlob,
  SyncEntityType,
  TextAnchor,
} from './types';

const VALID_COLORS: ReadonlySet<HighlightColor> = new Set(['yellow', 'green', 'blue', 'pink']);
const MAX_NOTE_LENGTH = 20_000;

function makeOutbox(
  entity: SyncEntityType,
  entityId: string,
  op: 'upsert' | 'delete',
  timestamp: number,
): OutboxEntry {
  return {
    id: `${entity}:${entityId}`,
    entity,
    entityId,
    op,
    timestamp,
  };
}

type LibraryStore = StoreNames<DocShelfDB>;
export type LibraryTransaction = IDBPTransaction<DocShelfDB, LibraryStore[], 'readwrite'>;

const LIBRARY_STORES: LibraryStore[] = [
  'folders',
  'docs',
  'sections',
  'annotations',
  'progress',
  'blobs',
  'outbox',
  'meta',
];

export async function openLibraryTransaction(): Promise<LibraryTransaction> {
  const db = await getDB();
  return db.transaction(LIBRARY_STORES, 'readwrite');
}

// Last-write-wins needs every edit to be newer than the version it replaces, even when that
// version came from a device whose clock runs ahead.
function nextTimestamp(previous = 0): number {
  return Math.max(Date.now(), previous + 1);
}

async function commitLocalChange(tx: { done: Promise<void> }): Promise<void> {
  await tx.done;
  notifyLocalChange();
}

export async function listAllFolders(includeDeleted = false): Promise<Folder[]> {
  const db = await getDB();
  const all = await db.getAll('folders');
  const filtered = includeDeleted ? all : all.filter((f) => !f.deletedAt);
  return filtered.sort((a, b) => a.name.localeCompare(b.name));
}

// IndexedDB does not index null keys, so the root is read in full. It also adopts items whose
// parent was deleted on another device, which would otherwise be unreachable.
export async function listFolders(parentId: string | null): Promise<Folder[]> {
  if (parentId === null) {
    const all = await listAllFolders();
    const liveIds = new Set(all.map((f) => f.id));
    return all.filter((f) => f.parentId === null || !liveIds.has(f.parentId));
  }
  const db = await getDB();
  const children = await db.getAllFromIndex('folders', 'by-parent', parentId);
  return children.filter((f) => !f.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getFolder(id: string): Promise<Folder | undefined> {
  const db = await getDB();
  const folder = await db.get('folders', id);
  return folder && !folder.deletedAt ? folder : undefined;
}

export async function getFolderPath(folderId: string | null): Promise<Folder[]> {
  if (!folderId) return [];
  const all = await listAllFolders();
  const byId = new Map(all.map((f) => [f.id, f]));
  const chain: Folder[] = [];
  const visited = new Set<string>();
  let current: string | null = folderId;

  while (current && !visited.has(current)) {
    visited.add(current);
    const node = byId.get(current);
    if (!node) break;
    chain.unshift(node);
    current = node.parentId;
  }
  return chain;
}

export async function createFolder(name: string, parentId: string | null = null): Promise<Folder> {
  const db = await getDB();
  const now = Date.now();
  const folder: Folder = {
    id: createId(),
    parentId,
    name: sanitizeName(name, 'New Folder'),
    createdAt: now,
    updatedAt: now,
  };
  const tx = db.transaction(['folders', 'outbox'], 'readwrite');
  await tx.objectStore('folders').put(folder);
  await tx.objectStore('outbox').put(makeOutbox('folder', folder.id, 'upsert', now));
  await commitLocalChange(tx);
  return folder;
}

export async function renameFolder(id: string, name: string): Promise<Folder> {
  const db = await getDB();
  const existing = await db.get('folders', id);
  if (!existing || existing.deletedAt) throw new Error('Folder not found');
  const now = nextTimestamp(existing.updatedAt);
  const updated: Folder = {
    ...existing,
    name: sanitizeName(name, existing.name),
    updatedAt: now,
  };
  const tx = db.transaction(['folders', 'outbox'], 'readwrite');
  await tx.objectStore('folders').put(updated);
  await tx.objectStore('outbox').put(makeOutbox('folder', updated.id, 'upsert', now));
  await commitLocalChange(tx);
  return updated;
}

export async function moveFolder(id: string, targetParentId: string | null): Promise<Folder> {
  if (id === targetParentId) {
    throw new Error('Cannot move a folder into itself');
  }
  const all = await listAllFolders();
  const byId = new Map(all.map((f) => [f.id, f]));
  const existing = byId.get(id);
  if (!existing) throw new Error('Folder not found');
  if (targetParentId !== null && !byId.has(targetParentId)) {
    throw new Error('Target folder not found');
  }

  // Guard against moving a folder into one of its descendants.
  let cursor = targetParentId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    if (cursor === id) {
      throw new Error('Cannot move a folder into its own descendant');
    }
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }

  const db = await getDB();
  const now = nextTimestamp(existing.updatedAt);
  const updated: Folder = { ...existing, parentId: targetParentId, updatedAt: now };
  const tx = db.transaction(['folders', 'outbox'], 'readwrite');
  await tx.objectStore('folders').put(updated);
  await tx.objectStore('outbox').put(makeOutbox('folder', updated.id, 'upsert', now));
  await commitLocalChange(tx);
  return updated;
}

export async function deleteFolder(id: string): Promise<void> {
  const tx = await openLibraryTransaction();
  const folders = await tx.objectStore('folders').getAll();

  const doomed = new Set<string>([id]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const f of folders) {
      if (!f.deletedAt && f.parentId && doomed.has(f.parentId) && !doomed.has(f.id)) {
        doomed.add(f.id);
        expanded = true;
      }
    }
  }

  for (const folder of folders) {
    if (!doomed.has(folder.id) || folder.deletedAt) continue;
    const now = nextTimestamp(folder.updatedAt);
    await tx.objectStore('folders').put({ ...folder, deletedAt: now, updatedAt: now });
    await tx.objectStore('outbox').put(makeOutbox('folder', folder.id, 'delete', now));
    for (const doc of await tx.objectStore('docs').index('by-folder').getAll(folder.id)) {
      if (!doc.deletedAt) await softDeleteDoc(tx, doc);
    }
  }

  await commitLocalChange(tx);
}

export async function listAllDocs(includeDeleted = false): Promise<Doc[]> {
  const db = await getDB();
  const all = await db.getAll('docs');
  const filtered = includeDeleted ? all : all.filter((d) => !d.deletedAt);
  return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listDocs(folderId: string | null): Promise<Doc[]> {
  if (folderId === null) {
    const [all, folders] = await Promise.all([listAllDocs(), listAllFolders()]);
    const liveIds = new Set(folders.map((f) => f.id));
    return all.filter((d) => d.folderId === null || !liveIds.has(d.folderId));
  }
  const db = await getDB();
  const docs = await db.getAllFromIndex('docs', 'by-folder', folderId);
  return docs.filter((d) => !d.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getDoc(id: string): Promise<Doc | undefined> {
  const db = await getDB();
  const doc = await db.get('docs', id);
  return doc && !doc.deletedAt ? doc : undefined;
}

export interface CreateDocInput {
  id?: string;
  folderId: string | null;
  title: string;
  sourceType: SourceType;
  originalName: string;
  originalSize: number;
  sections: { id?: string; title: string; markdown: string }[];
  originalBlob?: { blob: Blob; mimeType: string };
  assets?: { key: string; blob: Blob; mimeType: string }[];
}

export async function createDocWithContent(input: CreateDocInput): Promise<Doc> {
  const db = await getDB();
  const now = Date.now();
  const docId = input.id ?? createId();

  const sections: Section[] = input.sections.map((s, index) => ({
    id: s.id ?? createId(),
    docId,
    order: index,
    markdown: s.markdown,
    updatedAt: now,
  }));

  const sectionMetas: SectionMeta[] = input.sections.map((s, index) => ({
    id: sections[index]!.id,
    title: sanitizeName(s.title, `Section ${index + 1}`),
  }));

  const doc: Doc = {
    id: docId,
    folderId: input.folderId,
    title: sanitizeName(input.title, 'Untitled Document'),
    sourceType: input.sourceType,
    originalName: sanitizeName(input.originalName, 'document'),
    originalSize: input.originalSize,
    contentVersion: 1,
    sections: sectionMetas,
    hasOriginal: Boolean(input.originalBlob),
    createdAt: now,
    updatedAt: now,
  };

  const tx = db.transaction(['docs', 'sections', 'blobs', 'outbox'], 'readwrite');
  await tx.objectStore('docs').put(doc);
  await tx.objectStore('outbox').put(makeOutbox('doc', doc.id, 'upsert', now));

  for (const section of sections) {
    await tx.objectStore('sections').put(section);
    await tx.objectStore('outbox').put(makeOutbox('section', section.id, 'upsert', now));
  }

  if (input.originalBlob) {
    const key = originalBlobKey(doc);
    const entry: StoredBlob = {
      key,
      docId,
      kind: 'original',
      mimeType: input.originalBlob.mimeType,
      blob: input.originalBlob.blob,
      size: input.originalBlob.blob.size,
      createdAt: now,
    };
    await tx.objectStore('blobs').put(entry);
    await tx.objectStore('outbox').put(makeOutbox('blob', key, 'upsert', now));
  }

  if (input.assets) {
    for (const asset of input.assets) {
      const entry: StoredBlob = {
        key: asset.key,
        docId,
        kind: 'asset',
        mimeType: asset.mimeType,
        blob: asset.blob,
        size: asset.blob.size,
        createdAt: now,
      };
      await tx.objectStore('blobs').put(entry);
      await tx.objectStore('outbox').put(makeOutbox('blob', asset.key, 'upsert', now));
    }
  }

  await commitLocalChange(tx);
  return doc;
}

export async function renameDoc(id: string, title: string): Promise<Doc> {
  const db = await getDB();
  const existing = await db.get('docs', id);
  if (!existing || existing.deletedAt) throw new Error('Document not found');
  const now = nextTimestamp(existing.updatedAt);
  const updated: Doc = {
    ...existing,
    title: sanitizeName(title, existing.title),
    updatedAt: now,
  };
  const tx = db.transaction(['docs', 'outbox'], 'readwrite');
  await tx.objectStore('docs').put(updated);
  await tx.objectStore('outbox').put(makeOutbox('doc', updated.id, 'upsert', now));
  await commitLocalChange(tx);
  return updated;
}

export async function moveDoc(id: string, folderId: string | null): Promise<Doc> {
  const db = await getDB();
  const existing = await db.get('docs', id);
  if (!existing || existing.deletedAt) throw new Error('Document not found');
  if (folderId !== null) {
    const target = await db.get('folders', folderId);
    if (!target || target.deletedAt) throw new Error('Target folder not found');
  }
  const now = nextTimestamp(existing.updatedAt);
  const updated: Doc = { ...existing, folderId, updatedAt: now };
  const tx = db.transaction(['docs', 'outbox'], 'readwrite');
  await tx.objectStore('docs').put(updated);
  await tx.objectStore('outbox').put(makeOutbox('doc', updated.id, 'upsert', now));
  await commitLocalChange(tx);
  return updated;
}

export async function deleteDoc(id: string): Promise<void> {
  const tx = await openLibraryTransaction();
  const doc = await tx.objectStore('docs').get(id);
  if (doc && !doc.deletedAt) await softDeleteDoc(tx, doc);
  await commitLocalChange(tx);
}

async function softDeleteDoc(tx: LibraryTransaction, doc: Doc): Promise<void> {
  const now = nextTimestamp(doc.updatedAt);
  await tx.objectStore('docs').put({ ...doc, sections: [], deletedAt: now, updatedAt: now });
  await tx.objectStore('outbox').put(makeOutbox('doc', doc.id, 'delete', now));

  for (const ann of await tx.objectStore('annotations').index('by-doc').getAll(doc.id)) {
    if (ann.deletedAt) continue;
    const deletedAt = nextTimestamp(ann.updatedAt);
    await tx.objectStore('annotations').put({ ...ann, deletedAt, updatedAt: deletedAt });
    await tx.objectStore('outbox').put(makeOutbox('annotation', ann.id, 'delete', deletedAt));
  }
  await purgeDocContent(tx, doc.id);
}

// Frees the storage held by a deleted document. The tombstone in `docs` is what propagates the
// deletion; the server drops its own copies when it receives it.
export async function purgeDocContent(tx: LibraryTransaction, docId: string): Promise<void> {
  const outbox = tx.objectStore('outbox');
  for (const store of ['sections', 'blobs'] as const) {
    const entity = store === 'sections' ? 'section' : 'blob';
    for (const key of await tx.objectStore(store).index('by-doc').getAllKeys(docId)) {
      await tx.objectStore(store).delete(key);
      await outbox.delete(`${entity}:${key}`);
    }
  }
  await tx.objectStore('progress').delete(docId);
  await outbox.delete(`progress:${docId}`);
}

export async function getDocSections(docId: string): Promise<Section[]> {
  const db = await getDB();
  const sections = await db.getAllFromIndex('sections', 'by-doc', docId);
  return sections.sort((a, b) => a.order - b.order);
}

export async function saveSectionMarkdown(
  docId: string,
  sectionId: string,
  markdown: string,
  title?: string,
): Promise<{ doc: Doc; section: Section }> {
  const db = await getDB();
  const doc = await db.get('docs', docId);
  const existing = await db.get('sections', sectionId);
  if (!doc || doc.deletedAt || !existing || existing.docId !== docId) {
    throw new Error('Section not found');
  }
  const now = nextTimestamp(Math.max(doc.updatedAt, existing.updatedAt));
  const updatedSection: Section = { ...existing, markdown, updatedAt: now };
  const updatedSectionsMeta = title
    ? doc.sections.map((s) =>
        s.id === sectionId ? { ...s, title: sanitizeName(title, s.title) } : s,
      )
    : doc.sections;
  const updatedDoc: Doc = {
    ...doc,
    contentVersion: doc.contentVersion + 1,
    sections: updatedSectionsMeta,
    updatedAt: now,
  };

  const tx = db.transaction(['docs', 'sections', 'outbox'], 'readwrite');
  await tx.objectStore('sections').put(updatedSection);
  await tx.objectStore('docs').put(updatedDoc);
  await tx.objectStore('outbox').put(makeOutbox('section', sectionId, 'upsert', now));
  await tx.objectStore('outbox').put(makeOutbox('doc', docId, 'upsert', now));
  await commitLocalChange(tx);
  return { doc: updatedDoc, section: updatedSection };
}

export async function getBlob(key: string): Promise<StoredBlob | undefined> {
  const db = await getDB();
  return db.get('blobs', key);
}

export async function putBlob(entry: StoredBlob): Promise<void> {
  const db = await getDB();
  await db.put('blobs', entry);
}

export async function listAnnotationsByDoc(docId: string): Promise<Annotation[]> {
  const db = await getDB();
  const all = await db.getAllFromIndex('annotations', 'by-doc', docId);
  return all.filter((a) => !a.deletedAt).sort((a, b) => a.createdAt - b.createdAt);
}

export async function listAllAnnotations(includeDeleted = false): Promise<Annotation[]> {
  const db = await getDB();
  const all = await db.getAll('annotations');
  const filtered = includeDeleted ? all : all.filter((a) => !a.deletedAt);
  return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
}

export interface CreateAnnotationInput {
  id?: string;
  docId: string;
  sectionId: string;
  anchor: TextAnchor;
  note: string;
  color: HighlightColor;
  status?: AnnotationStatus;
}

export async function createAnnotation(input: CreateAnnotationInput): Promise<Annotation> {
  if (!VALID_COLORS.has(input.color)) {
    throw new Error('Invalid highlight color');
  }
  const db = await getDB();
  const now = Date.now();
  const annotation: Annotation = {
    id: input.id ?? createId(),
    docId: input.docId,
    sectionId: input.sectionId,
    anchor: input.anchor,
    note: input.note.slice(0, MAX_NOTE_LENGTH),
    color: input.color,
    status: input.status ?? 'anchored',
    createdAt: now,
    updatedAt: now,
  };
  const tx = db.transaction(['annotations', 'outbox'], 'readwrite');
  await tx.objectStore('annotations').put(annotation);
  await tx.objectStore('outbox').put(makeOutbox('annotation', annotation.id, 'upsert', now));
  await commitLocalChange(tx);
  return annotation;
}

export async function updateAnnotation(
  id: string,
  patch: Partial<Pick<Annotation, 'note' | 'color' | 'anchor' | 'status'>>,
): Promise<Annotation> {
  const db = await getDB();
  const existing = await db.get('annotations', id);
  if (!existing || existing.deletedAt) throw new Error('Annotation not found');
  if (patch.color && !VALID_COLORS.has(patch.color)) {
    throw new Error('Invalid highlight color');
  }
  const now = nextTimestamp(existing.updatedAt);
  const updated: Annotation = {
    ...existing,
    ...patch,
    note: patch.note !== undefined ? patch.note.slice(0, MAX_NOTE_LENGTH) : existing.note,
    updatedAt: now,
  };
  const tx = db.transaction(['annotations', 'outbox'], 'readwrite');
  await tx.objectStore('annotations').put(updated);
  await tx.objectStore('outbox').put(makeOutbox('annotation', updated.id, 'upsert', now));
  await commitLocalChange(tx);
  return updated;
}

export async function bulkUpdateAnnotations(annotations: Annotation[]): Promise<void> {
  if (annotations.length === 0) return;
  const db = await getDB();
  const tx = db.transaction(['annotations', 'outbox'], 'readwrite');
  for (const a of annotations) {
    const now = nextTimestamp(a.updatedAt);
    await tx.objectStore('annotations').put({ ...a, updatedAt: now });
    await tx.objectStore('outbox').put(makeOutbox('annotation', a.id, 'upsert', now));
  }
  await commitLocalChange(tx);
}

export async function deleteAnnotation(id: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('annotations', id);
  if (!existing || existing.deletedAt) return;
  const now = nextTimestamp(existing.updatedAt);
  const tx = db.transaction(['annotations', 'outbox'], 'readwrite');
  await tx.objectStore('annotations').put({ ...existing, deletedAt: now, updatedAt: now });
  await tx.objectStore('outbox').put(makeOutbox('annotation', id, 'delete', now));
  await commitLocalChange(tx);
}

export async function getProgress(docId: string): Promise<ReadingProgress | undefined> {
  const db = await getDB();
  return db.get('progress', docId);
}

export async function saveProgress(
  docId: string,
  sectionId: string,
  offset: number,
): Promise<ReadingProgress> {
  const db = await getDB();
  const existing = await db.get('progress', docId);
  const now = nextTimestamp(existing?.updatedAt);
  const record: ReadingProgress = {
    docId,
    sectionId,
    offset: Math.max(0, Math.min(1, Number.isFinite(offset) ? offset : 0)),
    updatedAt: now,
  };
  const tx = db.transaction(['progress', 'outbox'], 'readwrite');
  await tx.objectStore('progress').put(record);
  await tx.objectStore('outbox').put(makeOutbox('progress', docId, 'upsert', now));
  await commitLocalChange(tx);
  return record;
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  const db = await getDB();
  return db.getAllFromIndex('outbox', 'by-timestamp');
}

// Entries touched again after they were read stay queued for the next sync.
export async function acknowledgeOutbox(sent: OutboxEntry[]): Promise<void> {
  if (sent.length === 0) return;
  const db = await getDB();
  const tx = db.transaction('outbox', 'readwrite');
  for (const entry of sent) {
    const current = await tx.store.get(entry.id);
    if (current && current.timestamp <= entry.timestamp) await tx.store.delete(entry.id);
  }
  await tx.done;
}

export async function getMeta<T extends string | number>(key: string): Promise<T | undefined> {
  const db = await getDB();
  const rec = await db.get('meta', key);
  return rec?.value as T | undefined;
}

export async function setMeta(key: string, value: string | number): Promise<void> {
  const db = await getDB();
  await db.put('meta', { key, value });
}
