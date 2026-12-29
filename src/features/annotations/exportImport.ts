import {
  createAnnotation,
  listAllAnnotations,
  listAllDocs,
  updateAnnotation,
} from '@/lib/db/repositories';
import type { Annotation, HighlightColor } from '@/lib/db/types';

export interface ExportedAnnotationItem {
  id: string;
  docId: string;
  docTitle?: string;
  sectionId: string;
  anchor: Annotation['anchor'];
  note: string;
  color: HighlightColor;
  status: Annotation['status'];
  createdAt: number;
  updatedAt: number;
}

export interface AnnotationExportPayload {
  schemaVersion: 1;
  exportedAt: string;
  annotations: ExportedAnnotationItem[];
}

const VALID_COLORS = new Set<HighlightColor>(['yellow', 'green', 'blue', 'pink']);
const VALID_ID = /^[\w-]{1,64}$/;
const MAX_IMPORT_ITEMS = 50_000;

export async function exportAnnotationsPayload(): Promise<AnnotationExportPayload> {
  const [annotations, docs] = await Promise.all([listAllAnnotations(), listAllDocs()]);
  const titleByDocId = new Map(docs.map((d) => [d.id, d.title]));

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    annotations: annotations.map((a) => ({
      id: a.id,
      docId: a.docId,
      docTitle: titleByDocId.get(a.docId),
      sectionId: a.sectionId,
      anchor: a.anchor,
      note: a.note,
      color: a.color,
      status: a.status,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    })),
  };
}

export async function importAnnotationsPayload(
  rawJson: string,
): Promise<{ imported: number; updated: number; skipped: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Invalid annotations payload');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.annotations)) {
    throw new Error('Unsupported or malformed annotations format');
  }

  if (obj.annotations.length > MAX_IMPORT_ITEMS) {
    throw new Error('Annotations file exceeds maximum allowed size');
  }

  const [existingAnnotations, existingDocs] = await Promise.all([
    listAllAnnotations(true),
    listAllDocs(),
  ]);
  const existingById = new Map(existingAnnotations.map((a) => [a.id, a]));
  const docIds = new Set(existingDocs.map((d) => d.id));

  let imported = 0;
  let updated = 0;
  let skipped = 0;

  for (const rawItem of obj.annotations) {
    if (typeof rawItem !== 'object' || rawItem === null) {
      skipped++;
      continue;
    }
    const item = rawItem as Record<string, unknown>;
    const id = typeof item.id === 'string' && VALID_ID.test(item.id) ? item.id : null;
    const existing = id ? existingById.get(id) : undefined;
    const docId = typeof item.docId === 'string' ? item.docId : null;
    const sectionId = typeof item.sectionId === 'string' ? item.sectionId : null;
    const note = typeof item.note === 'string' ? item.note : '';
    const color = item.color as HighlightColor;
    const anchorRaw = item.anchor as Record<string, unknown> | undefined;

    if (
      !docId ||
      !docIds.has(docId) ||
      !sectionId ||
      !VALID_COLORS.has(color) ||
      !anchorRaw ||
      typeof anchorRaw.start !== 'number' ||
      typeof anchorRaw.end !== 'number' ||
      typeof anchorRaw.quote !== 'string' ||
      !anchorRaw.quote.trim()
    ) {
      skipped++;
      continue;
    }

    const anchor = {
      start: Math.max(0, Math.floor(anchorRaw.start)),
      end: Math.max(0, Math.floor(anchorRaw.end)),
      quote: anchorRaw.quote.slice(0, 5_000),
      prefix: typeof anchorRaw.prefix === 'string' ? anchorRaw.prefix.slice(0, 64) : '',
      suffix: typeof anchorRaw.suffix === 'string' ? anchorRaw.suffix.slice(0, 64) : '',
    };

    if (existing && !existing.deletedAt) {
      await updateAnnotation(existing.id, { note, color, anchor });
      updated++;
    } else {
      await createAnnotation({
        // Deletions are final across devices, so a deleted annotation returns under a new id.
        id: existing ? undefined : (id ?? undefined),
        docId,
        sectionId,
        anchor,
        note,
        color,
      });
      imported++;
    }
  }

  return { imported, updated, skipped };
}
