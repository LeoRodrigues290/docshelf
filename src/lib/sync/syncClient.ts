import { clearOutbox, getMeta, listOutbox, setMeta } from '@/lib/db/repositories';
import { getDB } from '@/lib/db/schema';
import type { Annotation, Doc, Folder, ReadingProgress, Section } from '@/lib/db/types';

export interface SyncResult {
  pushed: number;
  pulled: number;
  serverTime: number;
}

interface RemoteSyncResponse {
  serverTime: number;
  folders: Folder[];
  docs: Doc[];
  sections: Section[];
  annotations: Annotation[];
  progress: ReadingProgress[];
}

const CURSOR_KEY = 'lastSyncAt';

export async function runSync(fetchImpl: typeof fetch = fetch): Promise<SyncResult> {
  const db = await getDB();
  const pending = await listOutbox();

  const folders: Folder[] = [];
  const docs: Doc[] = [];
  const sections: Section[] = [];
  const annotations: Annotation[] = [];
  const progress: ReadingProgress[] = [];
  const blobKeys: string[] = [];

  for (const entry of pending) {
    if (entry.entity === 'folder') {
      const rec = await db.get('folders', entry.entityId);
      if (rec) folders.push(rec);
    } else if (entry.entity === 'doc') {
      const rec = await db.get('docs', entry.entityId);
      if (rec) docs.push(rec);
    } else if (entry.entity === 'section') {
      const rec = await db.get('sections', entry.entityId);
      if (rec) sections.push(rec);
    } else if (entry.entity === 'annotation') {
      const rec = await db.get('annotations', entry.entityId);
      if (rec) annotations.push(rec);
    } else if (entry.entity === 'progress') {
      const rec = await db.get('progress', entry.entityId);
      if (rec) progress.push(rec);
    } else if (entry.entity === 'blob') {
      blobKeys.push(entry.entityId);
    }
  }

  // Upload pending binary blobs first so remote references resolve immediately.
  const uploadedBlobIds: string[] = [];
  for (const key of blobKeys) {
    const stored = await db.get('blobs', key);
    if (!stored) {
      uploadedBlobIds.push(`blob:${key}`);
      continue;
    }
    const res = await fetchImpl(`/api/blobs/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': stored.mimeType || 'application/octet-stream' },
      body: stored.blob,
    });
    if (!res.ok) {
      throw new Error(`Blob upload failed (${res.status})`);
    }
    uploadedBlobIds.push(`blob:${key}`);
  }

  const pushedCount =
    folders.length + docs.length + sections.length + annotations.length + progress.length;

  if (pushedCount > 0) {
    const pushRes = await fetchImpl('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folders, docs, sections, annotations, progress }),
    });
    if (!pushRes.ok) {
      throw new Error(`Sync push failed (${pushRes.status})`);
    }
  }

  await clearOutbox([
    ...uploadedBlobIds,
    ...pending.filter((p) => p.entity !== 'blob').map((p) => p.id),
  ]);

  const since = (await getMeta<number>(CURSOR_KEY)) ?? 0;
  const pullRes = await fetchImpl(`/api/sync?since=${encodeURIComponent(String(since))}`, {
    method: 'GET',
  });
  if (!pullRes.ok) {
    throw new Error(`Sync pull failed (${pullRes.status})`);
  }

  const remote = (await pullRes.json()) as RemoteSyncResponse;
  let pulledCount = 0;

  const tx = db.transaction(
    ['folders', 'docs', 'sections', 'annotations', 'progress'],
    'readwrite',
  );

  for (const r of remote.folders ?? []) {
    const local = await tx.objectStore('folders').get(r.id);
    if (!local || r.updatedAt >= local.updatedAt) {
      await tx.objectStore('folders').put(r);
      pulledCount++;
    }
  }

  for (const r of remote.docs ?? []) {
    const local = await tx.objectStore('docs').get(r.id);
    if (!local || r.updatedAt >= local.updatedAt) {
      await tx.objectStore('docs').put(r);
      pulledCount++;
    }
  }

  for (const r of remote.sections ?? []) {
    const local = await tx.objectStore('sections').get(r.id);
    if (!local || r.updatedAt >= local.updatedAt) {
      await tx.objectStore('sections').put(r);
      pulledCount++;
    }
  }

  for (const r of remote.annotations ?? []) {
    const local = await tx.objectStore('annotations').get(r.id);
    if (!local || r.updatedAt >= local.updatedAt) {
      await tx.objectStore('annotations').put(r);
      pulledCount++;
    }
  }

  for (const r of remote.progress ?? []) {
    const local = await tx.objectStore('progress').get(r.docId);
    if (!local || r.updatedAt >= local.updatedAt) {
      await tx.objectStore('progress').put(r);
      pulledCount++;
    }
  }

  await tx.done;

  const nextCursor = typeof remote.serverTime === 'number' ? remote.serverTime : Date.now();
  await setMeta(CURSOR_KEY, nextCursor);

  return {
    pushed: pushedCount + uploadedBlobIds.length,
    pulled: pulledCount,
    serverTime: nextCursor,
  };
}
