import { deleteDocBlobs } from '../_lib/blobKeys';
import type { Env } from '../_lib/env';
import { errorResponse, jsonResponse } from '../_lib/http';
import { parseSyncPayload, type SyncPayload } from '../_lib/syncPayload';

interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  rev: number;
}

interface DocRow {
  id: string;
  folder_id: string | null;
  title: string;
  source_type: string;
  original_name: string;
  original_size: number;
  content_version: number;
  sections_json: string;
  has_original: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  rev: number;
}

interface SectionRow {
  id: string;
  doc_id: string;
  section_order: number;
  markdown: string;
  updated_at: number;
  rev: number;
}

interface AnnotationRow {
  id: string;
  doc_id: string;
  section_id: string;
  anchor_json: string;
  note: string;
  color: string;
  status: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  rev: number;
}

interface ProgressRow {
  doc_id: string;
  section_id: string;
  offset: number;
  updated_at: number;
  rev: number;
}

const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_RECORDS = 500;
const PAGE_ROWS = 500;
const PAGE_MARKDOWN_BYTES = 512 * 1024;

function parseStoredJson<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

function withDeletedAt(deletedAt: number | null): { deletedAt?: number } {
  return deletedAt === null ? {} : { deletedAt };
}

function toFolder(r: FolderRow) {
  return {
    id: r.id,
    parentId: r.parent_id,
    name: r.name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...withDeletedAt(r.deleted_at),
  };
}

function toDoc(r: DocRow) {
  return {
    id: r.id,
    folderId: r.folder_id,
    title: r.title,
    sourceType: r.source_type,
    originalName: r.original_name,
    originalSize: r.original_size,
    contentVersion: r.content_version,
    sections: parseStoredJson<unknown[]>(r.sections_json, []),
    hasOriginal: Boolean(r.has_original),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...withDeletedAt(r.deleted_at),
  };
}

function toSection(r: SectionRow) {
  return {
    id: r.id,
    docId: r.doc_id,
    order: r.section_order,
    markdown: r.markdown,
    updatedAt: r.updated_at,
  };
}

function toAnnotation(r: AnnotationRow) {
  return {
    id: r.id,
    docId: r.doc_id,
    sectionId: r.section_id,
    anchor: parseStoredJson(r.anchor_json, { start: 0, end: 0, quote: '', prefix: '', suffix: '' }),
    note: r.note,
    color: r.color,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...withDeletedAt(r.deleted_at),
  };
}

function toProgress(r: ProgressRow) {
  return {
    docId: r.doc_id,
    sectionId: r.section_id,
    offset: r.offset,
    updatedAt: r.updated_at,
  };
}

function lastRevWithinBudget(sizes: { rev: number; bytes: number }[]): number {
  let bytes = 0;
  let last = 0;
  for (const row of sizes) {
    bytes += row.bytes;
    if (last > 0 && bytes > PAGE_MARKDOWN_BYTES) return last;
    last = row.rev;
  }
  return sizes.length < PAGE_ROWS ? Infinity : last;
}

function lastRevOfFullPage(rows: { rev: number }[]): number {
  return rows.length < PAGE_ROWS ? Infinity : rows[rows.length - 1]!.rev;
}

// Returns everything after `since` in revision order, one bounded page at a time.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const db = env.DB;
  if (!db) return errorResponse('D1 database binding not configured', 503);

  const since = Number(new URL(request.url).searchParams.get('since') ?? '0');
  if (!Number.isSafeInteger(since) || since < 0) return errorResponse('Invalid cursor', 400);

  const pageOf = (table: string, columns = '*') =>
    db
      .prepare(`SELECT ${columns} FROM ${table} WHERE rev > ? ORDER BY rev LIMIT ${PAGE_ROWS}`)
      .bind(since);

  const [state, folders, docs, annotations, progress, sectionSizes] = (await db.batch([
    db.prepare('SELECT rev FROM sync_state'),
    pageOf('folders'),
    pageOf('docs'),
    pageOf('annotations'),
    pageOf('progress'),
    pageOf('sections', 'rev, LENGTH(CAST(markdown AS BLOB)) AS bytes'),
  ])) as [
    D1Result<{ rev: number }>,
    D1Result<FolderRow>,
    D1Result<DocRow>,
    D1Result<AnnotationRow>,
    D1Result<ProgressRow>,
    D1Result<{ rev: number; bytes: number }>,
  ];

  const latest = state.results[0]?.rev ?? 0;
  const cursor = Math.min(
    latest,
    lastRevOfFullPage(folders.results),
    lastRevOfFullPage(docs.results),
    lastRevOfFullPage(annotations.results),
    lastRevOfFullPage(progress.results),
    lastRevWithinBudget(sectionSizes.results),
  );
  const isInPage = (row: { rev: number }) => row.rev <= cursor;

  const sections = await db
    .prepare('SELECT * FROM sections WHERE rev > ? AND rev <= ? ORDER BY rev')
    .bind(since, cursor)
    .all<SectionRow>();

  return jsonResponse({
    cursor,
    hasMore: cursor < latest,
    folders: folders.results.filter(isInPage).map(toFolder),
    docs: docs.results.filter(isInPage).map(toDoc),
    sections: sections.results.map(toSection),
    annotations: annotations.results.filter(isInPage).map(toAnnotation),
    progress: progress.results.filter(isInPage).map(toProgress),
  });
};

// Conflicts resolve by last write, except that a deletion is never undone by a late edit.
function buildUpserts(db: D1Database, payload: SyncPayload): D1PreparedStatement[] {
  const total =
    payload.folders.length +
    payload.docs.length +
    payload.sections.length +
    payload.annotations.length +
    payload.progress.length;
  let position = 0;
  // `sync_state` is advanced by `total` first; each row then takes its own slot in that range.
  const stepsBack = () => total - ++position;
  const rev = '(SELECT rev FROM sync_state) - ?';
  const statements: D1PreparedStatement[] = [];

  for (const f of payload.folders) {
    statements.push(
      db
        .prepare(
          `INSERT INTO folders (id, parent_id, name, created_at, updated_at, deleted_at, rev)
           VALUES (?, ?, ?, ?, ?, ?, ${rev})
           ON CONFLICT(id) DO UPDATE SET
             parent_id = excluded.parent_id,
             name = excluded.name,
             updated_at = MAX(folders.updated_at, excluded.updated_at),
             deleted_at = COALESCE(folders.deleted_at, excluded.deleted_at),
             rev = excluded.rev
           WHERE excluded.updated_at >= folders.updated_at OR excluded.deleted_at IS NOT NULL`,
        )
        .bind(f.id, f.parentId, f.name, f.createdAt, f.updatedAt, f.deletedAt, stepsBack()),
    );
  }

  for (const d of payload.docs) {
    statements.push(
      db
        .prepare(
          `INSERT INTO docs (id, folder_id, title, source_type, original_name, original_size,
             content_version, sections_json, has_original, created_at, updated_at, deleted_at, rev)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${rev})
           ON CONFLICT(id) DO UPDATE SET
             folder_id = excluded.folder_id,
             title = excluded.title,
             content_version = excluded.content_version,
             sections_json = excluded.sections_json,
             has_original = excluded.has_original,
             updated_at = MAX(docs.updated_at, excluded.updated_at),
             deleted_at = COALESCE(docs.deleted_at, excluded.deleted_at),
             rev = excluded.rev
           WHERE excluded.updated_at >= docs.updated_at OR excluded.deleted_at IS NOT NULL`,
        )
        .bind(
          d.id,
          d.folderId,
          d.title,
          d.sourceType,
          d.originalName,
          d.originalSize,
          d.contentVersion,
          JSON.stringify(d.sections),
          d.hasOriginal ? 1 : 0,
          d.createdAt,
          d.updatedAt,
          d.deletedAt,
          stepsBack(),
        ),
    );
    if (d.deletedAt !== null) {
      statements.push(
        db.prepare('DELETE FROM sections WHERE doc_id = ?').bind(d.id),
        db.prepare('DELETE FROM progress WHERE doc_id = ?').bind(d.id),
      );
    }
  }

  const docIsAlive = 'NOT EXISTS (SELECT 1 FROM docs WHERE id = ? AND deleted_at IS NOT NULL)';

  for (const s of payload.sections) {
    statements.push(
      db
        .prepare(
          `INSERT INTO sections (id, doc_id, section_order, markdown, updated_at, rev)
           SELECT ?, ?, ?, ?, ?, ${rev} WHERE ${docIsAlive}
           ON CONFLICT(id) DO UPDATE SET
             section_order = excluded.section_order,
             markdown = excluded.markdown,
             updated_at = excluded.updated_at,
             rev = excluded.rev
           WHERE excluded.updated_at >= sections.updated_at`,
        )
        .bind(s.id, s.docId, s.order, s.markdown, s.updatedAt, stepsBack(), s.docId),
    );
  }

  for (const a of payload.annotations) {
    statements.push(
      db
        .prepare(
          `INSERT INTO annotations (id, doc_id, section_id, anchor_json, note, color, status,
             created_at, updated_at, deleted_at, rev)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${rev})
           ON CONFLICT(id) DO UPDATE SET
             anchor_json = excluded.anchor_json,
             note = excluded.note,
             color = excluded.color,
             status = excluded.status,
             updated_at = MAX(annotations.updated_at, excluded.updated_at),
             deleted_at = COALESCE(annotations.deleted_at, excluded.deleted_at),
             rev = excluded.rev
           WHERE excluded.updated_at >= annotations.updated_at OR excluded.deleted_at IS NOT NULL`,
        )
        .bind(
          a.id,
          a.docId,
          a.sectionId,
          JSON.stringify(a.anchor),
          a.note,
          a.color,
          a.status,
          a.createdAt,
          a.updatedAt,
          a.deletedAt,
          stepsBack(),
        ),
    );
  }

  for (const p of payload.progress) {
    statements.push(
      db
        .prepare(
          `INSERT INTO progress (doc_id, section_id, offset, updated_at, rev)
           SELECT ?, ?, ?, ?, ${rev} WHERE ${docIsAlive}
           ON CONFLICT(doc_id) DO UPDATE SET
             section_id = excluded.section_id,
             offset = excluded.offset,
             updated_at = excluded.updated_at,
             rev = excluded.rev
           WHERE excluded.updated_at >= progress.updated_at`,
        )
        .bind(p.docId, p.sectionId, p.offset, p.updatedAt, stepsBack(), p.docId),
    );
  }

  return [
    db.prepare('UPDATE sync_state SET rev = rev + ? RETURNING rev').bind(total),
    ...statements,
  ];
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  const { DB: db, BUCKET: bucket } = env;
  if (!db) return errorResponse('D1 database binding not configured', 503);

  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) return errorResponse('Payload too large', 413);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return errorResponse('Invalid JSON body', 400);
  }

  const payload = parseSyncPayload(body);
  if (!payload) return errorResponse('Invalid sync payload', 400);
  const { rejected, ...records } = payload;
  const total = Object.values(records).reduce((sum, items) => sum + items.length, 0);
  if (total > MAX_RECORDS) return errorResponse('Too many records', 413);

  const [state] = await db.batch<{ rev: number }>(buildUpserts(db, payload));
  const rev = state?.results[0]?.rev ?? 0;

  if (bucket) {
    const deleted = payload.docs.filter((d) => d.deletedAt !== null);
    waitUntil(Promise.all(deleted.map((d) => deleteDocBlobs(bucket, d.id))));
  }

  return jsonResponse({ previousRev: rev - total, rev, rejected });
};
