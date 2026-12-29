import { verifyAccessRequest } from '../_lib/auth';
import { jsonResponse, type Env } from '../_lib/env';

interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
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
}

interface SectionRow {
  id: string;
  doc_id: string;
  section_order: number;
  markdown: string;
  updated_at: number;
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
}

interface ProgressRow {
  doc_id: string;
  section_id: string;
  offset: number;
  updated_at: number;
}

const VALID_SOURCE_TYPES = new Set(['md', 'pdf', 'docx', 'epub']);
const VALID_COLORS = new Set(['yellow', 'green', 'blue', 'pink']);
const VALID_STATUSES = new Set(['anchored', 'orphaned']);
const MAX_BATCH_SIZE = 500;

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAccessRequest(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);
  if (!env.DB) return jsonResponse({ error: 'D1 database binding not configured' }, 503);

  const url = new URL(request.url);
  const sinceRaw = Number(url.searchParams.get('since') ?? '0');
  const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;

  const [folders, docs, sections, annotations, progress] = await Promise.all([
    env.DB.prepare('SELECT * FROM folders WHERE updated_at > ? ORDER BY updated_at ASC')
      .bind(since)
      .all<FolderRow>(),
    env.DB.prepare('SELECT * FROM docs WHERE updated_at > ? ORDER BY updated_at ASC')
      .bind(since)
      .all<DocRow>(),
    env.DB.prepare('SELECT * FROM sections WHERE updated_at > ? ORDER BY updated_at ASC')
      .bind(since)
      .all<SectionRow>(),
    env.DB.prepare('SELECT * FROM annotations WHERE updated_at > ? ORDER BY updated_at ASC')
      .bind(since)
      .all<AnnotationRow>(),
    env.DB.prepare('SELECT * FROM progress WHERE updated_at > ? ORDER BY updated_at ASC')
      .bind(since)
      .all<ProgressRow>(),
  ]);

  return jsonResponse({
    serverTime: Date.now(),
    folders: folders.results.map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      name: r.name,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      ...(r.deleted_at !== null ? { deletedAt: r.deleted_at } : {}),
    })),
    docs: docs.results.map((r) => ({
      id: r.id,
      folderId: r.folder_id,
      title: r.title,
      sourceType: r.source_type,
      originalName: r.original_name,
      originalSize: r.original_size,
      contentVersion: r.content_version,
      sections: JSON.parse(r.sections_json),
      hasOriginal: Boolean(r.has_original),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      ...(r.deleted_at !== null ? { deletedAt: r.deleted_at } : {}),
    })),
    sections: sections.results.map((r) => ({
      id: r.id,
      docId: r.doc_id,
      order: r.section_order,
      markdown: r.markdown,
      updatedAt: r.updated_at,
    })),
    annotations: annotations.results.map((r) => ({
      id: r.id,
      docId: r.doc_id,
      sectionId: r.section_id,
      anchor: JSON.parse(r.anchor_json),
      note: r.note,
      color: r.color,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      ...(r.deleted_at !== null ? { deletedAt: r.deleted_at } : {}),
    })),
    progress: progress.results.map((r) => ({
      docId: r.doc_id,
      sectionId: r.section_id,
      offset: r.offset,
      updatedAt: r.updated_at,
    })),
  });
};

interface SyncPushPayload {
  folders?: Array<{
    id: string;
    parentId: string | null;
    name: string;
    createdAt: number;
    updatedAt: number;
    deletedAt?: number;
  }>;
  docs?: Array<{
    id: string;
    folderId: string | null;
    title: string;
    sourceType: string;
    originalName: string;
    originalSize: number;
    contentVersion: number;
    sections: unknown[];
    hasOriginal: boolean;
    createdAt: number;
    updatedAt: number;
    deletedAt?: number;
  }>;
  sections?: Array<{
    id: string;
    docId: string;
    order: number;
    markdown: string;
    updatedAt: number;
  }>;
  annotations?: Array<{
    id: string;
    docId: string;
    sectionId: string;
    anchor: unknown;
    note: string;
    color: string;
    status: string;
    createdAt: number;
    updatedAt: number;
    deletedAt?: number;
  }>;
  progress?: Array<{
    docId: string;
    sectionId: string;
    offset: number;
    updatedAt: number;
  }>;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAccessRequest(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);
  if (!env.DB) return jsonResponse({ error: 'D1 database binding not configured' }, 503);

  let body: SyncPushPayload;
  try {
    body = (await request.json()) as SyncPushPayload;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const statements: D1PreparedStatement[] = [];

  for (const f of (body.folders ?? []).slice(0, MAX_BATCH_SIZE)) {
    if (
      !f?.id ||
      typeof f.name !== 'string' ||
      !isFiniteNum(f.createdAt) ||
      !isFiniteNum(f.updatedAt)
    )
      continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO folders (id, parent_id, name, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           parent_id = excluded.parent_id,
           name = excluded.name,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at
         WHERE excluded.updated_at >= folders.updated_at`,
      ).bind(
        f.id,
        f.parentId ?? null,
        f.name.slice(0, 200),
        f.createdAt,
        f.updatedAt,
        f.deletedAt ?? null,
      ),
    );
  }

  for (const d of (body.docs ?? []).slice(0, MAX_BATCH_SIZE)) {
    if (
      !d?.id ||
      !VALID_SOURCE_TYPES.has(d.sourceType) ||
      !isFiniteNum(d.createdAt) ||
      !isFiniteNum(d.updatedAt)
    )
      continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO docs (id, folder_id, title, source_type, original_name, original_size, content_version, sections_json, has_original, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           folder_id = excluded.folder_id,
           title = excluded.title,
           content_version = excluded.content_version,
           sections_json = excluded.sections_json,
           has_original = excluded.has_original,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at
         WHERE excluded.updated_at >= docs.updated_at`,
      ).bind(
        d.id,
        d.folderId ?? null,
        String(d.title).slice(0, 200),
        d.sourceType,
        String(d.originalName).slice(0, 255),
        Math.max(0, Number(d.originalSize) || 0),
        Math.max(1, Number(d.contentVersion) || 1),
        JSON.stringify(Array.isArray(d.sections) ? d.sections : []),
        d.hasOriginal ? 1 : 0,
        d.createdAt,
        d.updatedAt,
        d.deletedAt ?? null,
      ),
    );
  }

  for (const s of (body.sections ?? []).slice(0, MAX_BATCH_SIZE)) {
    if (!s?.id || !s.docId || typeof s.markdown !== 'string' || !isFiniteNum(s.updatedAt)) continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO sections (id, doc_id, section_order, markdown, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           section_order = excluded.section_order,
           markdown = excluded.markdown,
           updated_at = excluded.updated_at
         WHERE excluded.updated_at >= sections.updated_at`,
      ).bind(s.id, s.docId, Math.max(0, Math.floor(s.order)), s.markdown, s.updatedAt),
    );
  }

  for (const a of (body.annotations ?? []).slice(0, MAX_BATCH_SIZE)) {
    if (
      !a?.id ||
      !VALID_COLORS.has(a.color) ||
      !VALID_STATUSES.has(a.status) ||
      !isFiniteNum(a.createdAt) ||
      !isFiniteNum(a.updatedAt)
    ) {
      continue;
    }
    statements.push(
      env.DB.prepare(
        `INSERT INTO annotations (id, doc_id, section_id, anchor_json, note, color, status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           anchor_json = excluded.anchor_json,
           note = excluded.note,
           color = excluded.color,
           status = excluded.status,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at
         WHERE excluded.updated_at >= annotations.updated_at`,
      ).bind(
        a.id,
        a.docId,
        a.sectionId,
        JSON.stringify(a.anchor ?? {}),
        String(a.note ?? '').slice(0, 20_000),
        a.color,
        a.status,
        a.createdAt,
        a.updatedAt,
        a.deletedAt ?? null,
      ),
    );
  }

  for (const p of (body.progress ?? []).slice(0, MAX_BATCH_SIZE)) {
    if (!p?.docId || !p.sectionId || !isFiniteNum(p.updatedAt)) continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO progress (doc_id, section_id, offset, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(doc_id) DO UPDATE SET
           section_id = excluded.section_id,
           offset = excluded.offset,
           updated_at = excluded.updated_at
         WHERE excluded.updated_at >= progress.updated_at`,
      ).bind(p.docId, p.sectionId, Math.max(0, Math.min(1, Number(p.offset) || 0)), p.updatedAt),
    );
  }

  if (statements.length > 0) {
    await env.DB.batch(statements);
  }

  return jsonResponse({ ok: true, applied: statements.length, serverTime: Date.now() });
};
