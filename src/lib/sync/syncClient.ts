import {
  acknowledgeOutbox,
  getMeta,
  listOutbox,
  openLibraryTransaction,
  purgeDocContent,
  setMeta,
  type LibraryTransaction,
} from '@/lib/db/repositories';
import { getDB } from '@/lib/db/schema';
import type {
  Annotation,
  Doc,
  Folder,
  OutboxEntry,
  ReadingProgress,
  Section,
  SyncEntityType,
} from '@/lib/db/types';
import { apiFetch, SyncError } from './api';
import { CURSOR_KEY } from './cursor';

export interface SyncResult {
  pushed: number;
  pulled: number;
  failed: number;
}

interface PullPage {
  cursor: number;
  hasMore: boolean;
  folders: Folder[];
  docs: Doc[];
  sections: Section[];
  annotations: Annotation[];
  progress: ReadingProgress[];
}

interface PushResponse {
  previousRev: number;
  rev: number;
  rejected: string[];
}

type RecordEntity = Exclude<SyncEntityType, 'blob'>;
type RecordStore = 'folders' | 'docs' | 'sections' | 'annotations' | 'progress';

interface OutgoingRecord {
  entry: OutboxEntry;
  store: RecordStore;
  json: string;
}

const STORE_BY_ENTITY: Record<RecordEntity, RecordStore> = {
  folder: 'folders',
  section: 'sections',
  doc: 'docs',
  annotation: 'annotations',
  progress: 'progress',
};
// Sections go before their document so another device never sees a document without content.
const PUSH_ORDER = Object.keys(STORE_BY_ENTITY) as RecordEntity[];

const MAX_BATCH_RECORDS = 100;
const MAX_BATCH_CHARS = 256 * 1024;

let inFlight: Promise<SyncResult> | null = null;

export function runSync(): Promise<SyncResult> {
  inFlight ??= performSync().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function performSync(): Promise<SyncResult> {
  const pulled = await pullChanges();
  const records = await pushRecords();
  const files = await pushBlobs();
  return {
    pulled,
    pushed: records.pushed + files.pushed,
    failed: records.failed + files.failed,
  };
}

async function pullChanges(): Promise<number> {
  let applied = 0;
  let hasMore = true;
  while (hasMore) {
    const cursor = (await getMeta<number>(CURSOR_KEY)) ?? 0;
    const response = await apiFetch(`/api/sync?since=${cursor}`);
    const page = (await response.json()) as PullPage;
    applied += await mergePage(page);
    hasMore = page.hasMore && page.cursor > cursor;
  }
  return applied;
}

interface Versioned {
  updatedAt: number;
  deletedAt?: number;
}

// Last write wins, except that deletions are final.
function shouldApply(local: Versioned | undefined, remote: Versioned): boolean {
  if (!local) return true;
  if (Boolean(local.deletedAt) !== Boolean(remote.deletedAt)) return Boolean(remote.deletedAt);
  return remote.updatedAt > local.updatedAt;
}

async function dropSupersededEntry(tx: LibraryTransaction, id: string, updatedAt: number) {
  const outbox = tx.objectStore('outbox');
  const entry = await outbox.get(id);
  if (entry && entry.timestamp <= updatedAt) await outbox.delete(id);
}

async function mergePage(page: PullPage): Promise<number> {
  const tx = await openLibraryTransaction();
  let applied = 0;

  for (const folder of page.folders) {
    const store = tx.objectStore('folders');
    if (!shouldApply(await store.get(folder.id), folder)) continue;
    await store.put(folder);
    await dropSupersededEntry(tx, `folder:${folder.id}`, folder.updatedAt);
    applied++;
  }

  for (const doc of page.docs) {
    const store = tx.objectStore('docs');
    if (!shouldApply(await store.get(doc.id), doc)) continue;
    await store.put(doc);
    await dropSupersededEntry(tx, `doc:${doc.id}`, doc.updatedAt);
    if (doc.deletedAt) await purgeDocContent(tx, doc.id);
    applied++;
  }

  for (const section of page.sections) {
    const store = tx.objectStore('sections');
    const owner = await tx.objectStore('docs').get(section.docId);
    if (owner?.deletedAt || !shouldApply(await store.get(section.id), section)) continue;
    await store.put(section);
    await dropSupersededEntry(tx, `section:${section.id}`, section.updatedAt);
    applied++;
  }

  for (const annotation of page.annotations) {
    const store = tx.objectStore('annotations');
    if (!shouldApply(await store.get(annotation.id), annotation)) continue;
    await store.put(annotation);
    await dropSupersededEntry(tx, `annotation:${annotation.id}`, annotation.updatedAt);
    applied++;
  }

  for (const progress of page.progress) {
    const store = tx.objectStore('progress');
    const owner = await tx.objectStore('docs').get(progress.docId);
    if (owner?.deletedAt || !shouldApply(await store.get(progress.docId), progress)) continue;
    await store.put(progress);
    await dropSupersededEntry(tx, `progress:${progress.docId}`, progress.updatedAt);
    applied++;
  }

  await tx.objectStore('meta').put({ key: CURSOR_KEY, value: page.cursor });
  await tx.done;
  return applied;
}

async function collectOutgoing(): Promise<OutgoingRecord[]> {
  const db = await getDB();
  const pending = (await listOutbox())
    .filter((entry) => entry.entity !== 'blob')
    .sort(
      (a, b) =>
        PUSH_ORDER.indexOf(a.entity as RecordEntity) - PUSH_ORDER.indexOf(b.entity as RecordEntity),
    );

  const outgoing: OutgoingRecord[] = [];
  const orphaned: OutboxEntry[] = [];
  for (const entry of pending) {
    const store = STORE_BY_ENTITY[entry.entity as RecordEntity];
    const record = await db.get(store, entry.entityId);
    if (record) outgoing.push({ entry, store, json: JSON.stringify(record) });
    else orphaned.push(entry);
  }
  await acknowledgeOutbox(orphaned);
  return outgoing;
}

function* toBatches(records: OutgoingRecord[]): Generator<OutgoingRecord[]> {
  let batch: OutgoingRecord[] = [];
  let chars = 0;
  for (const record of records) {
    const isFull =
      batch.length >= MAX_BATCH_RECORDS || chars + record.json.length > MAX_BATCH_CHARS;
    if (batch.length > 0 && isFull) {
      yield batch;
      batch = [];
      chars = 0;
    }
    batch.push(record);
    chars += record.json.length;
  }
  if (batch.length > 0) yield batch;
}

function serializeBatch(batch: OutgoingRecord[]): string {
  const groups = new Map<RecordStore, string[]>();
  for (const { store, json } of batch) {
    groups.set(store, [...(groups.get(store) ?? []), json]);
  }
  return `{${Array.from(groups, ([store, items]) => `"${store}":[${items.join(',')}]`).join(',')}}`;
}

async function pushRecords(): Promise<{ pushed: number; failed: number }> {
  let pushed = 0;
  let failed = 0;
  for (const batch of toBatches(await collectOutgoing())) {
    const response = await apiFetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: serializeBatch(batch),
    });
    const result = (await response.json()) as PushResponse;
    const rejected = new Set(result.rejected);
    const accepted = batch.map((r) => r.entry).filter((entry) => !rejected.has(entry.id));
    await acknowledgeOutbox(accepted);
    pushed += accepted.length;
    failed += batch.length - accepted.length;

    // When nobody else wrote in between, skip downloading our own changes again.
    if ((await getMeta<number>(CURSOR_KEY)) === result.previousRev) {
      await setMeta(CURSOR_KEY, result.rev);
    }
  }
  return { pushed, failed };
}

async function pushBlobs(): Promise<{ pushed: number; failed: number }> {
  const db = await getDB();
  const pending = (await listOutbox()).filter((entry) => entry.entity === 'blob');
  let pushed = 0;
  let failed = 0;
  for (const entry of pending) {
    const stored = await db.get('blobs', entry.entityId);
    if (stored) {
      try {
        await apiFetch(`/api/blobs/${stored.key}`, { method: 'PUT', body: stored.blob });
        pushed++;
      } catch (err) {
        // One refused file must not hold back the others; it stays queued for the next sync.
        if (!(err instanceof SyncError) || err.kind !== 'failed') throw err;
        failed++;
        continue;
      }
    }
    await acknowledgeOutbox([entry]);
  }
  return { pushed, failed };
}
