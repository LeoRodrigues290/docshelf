export interface FolderRecord {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface DocRecord {
  id: string;
  folderId: string | null;
  title: string;
  sourceType: string;
  originalName: string;
  originalSize: number;
  contentVersion: number;
  sections: { id: string; title: string }[];
  hasOriginal: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface SectionRecord {
  id: string;
  docId: string;
  order: number;
  markdown: string;
  updatedAt: number;
}

export interface AnnotationRecord {
  id: string;
  docId: string;
  sectionId: string;
  anchor: { start: number; end: number; quote: string; prefix: string; suffix: string };
  note: string;
  color: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ProgressRecord {
  docId: string;
  sectionId: string;
  offset: number;
  updatedAt: number;
}

export interface SyncPayload {
  folders: FolderRecord[];
  docs: DocRecord[];
  sections: SectionRecord[];
  annotations: AnnotationRecord[];
  progress: ProgressRecord[];
  rejected: string[];
}

// D1 caps a row at 2 MB.
export const MAX_MARKDOWN_BYTES = 1_900_000;
const MAX_NAME_LENGTH = 255;
const MAX_NOTE_LENGTH = 20_000;
const MAX_QUOTE_LENGTH = 5_000;
const MAX_CONTEXT_LENGTH = 64;

const ID_PATTERN = /^[\w-]{1,64}$/;
const SOURCE_TYPES = new Set(['md', 'pdf', 'docx', 'epub']);
const COLORS = new Set(['yellow', 'green', 'blue', 'pink']);
const STATUSES = new Set(['anchored', 'orphaned']);

type Raw = Record<string, unknown>;

class InvalidField extends Error {}

function check<T>(condition: boolean, value: unknown): T {
  if (!condition) throw new InvalidField();
  return value as T;
}

const id = (v: unknown) => check<string>(typeof v === 'string' && ID_PATTERN.test(v), v);
const nullableId = (v: unknown) => (v === null || v === undefined ? null : id(v));
const integer = (v: unknown) => check<number>(Number.isSafeInteger(v) && (v as number) >= 0, v);
const optionalInteger = (v: unknown) => (v === null || v === undefined ? null : integer(v));
const text = (v: unknown, max: number) => check<string>(typeof v === 'string', v).slice(0, max);
const oneOf = (v: unknown, allowed: Set<string>) => check<string>(allowed.has(v as string), v);
const fraction = (v: unknown) =>
  Math.min(1, Math.max(0, check<number>(typeof v === 'number' && Number.isFinite(v), v)));
const object = (v: unknown) => check<Raw>(typeof v === 'object' && v !== null, v);
const list = (v: unknown) => check<unknown[]>(Array.isArray(v), v);

function markdown(v: unknown): string {
  const value = check<string>(typeof v === 'string', v);
  check(new TextEncoder().encode(value).byteLength <= MAX_MARKDOWN_BYTES, value);
  return value;
}

function parseFolder(raw: Raw): FolderRecord {
  return {
    id: id(raw.id),
    parentId: nullableId(raw.parentId),
    name: text(raw.name, MAX_NAME_LENGTH),
    createdAt: integer(raw.createdAt),
    updatedAt: integer(raw.updatedAt),
    deletedAt: optionalInteger(raw.deletedAt),
  };
}

function parseDoc(raw: Raw): DocRecord {
  return {
    id: id(raw.id),
    folderId: nullableId(raw.folderId),
    title: text(raw.title, MAX_NAME_LENGTH),
    sourceType: oneOf(raw.sourceType, SOURCE_TYPES),
    originalName: text(raw.originalName, MAX_NAME_LENGTH),
    originalSize: integer(raw.originalSize),
    contentVersion: integer(raw.contentVersion),
    sections: list(raw.sections).map((item) => {
      const meta = object(item);
      return { id: id(meta.id), title: text(meta.title, MAX_NAME_LENGTH) };
    }),
    hasOriginal: raw.hasOriginal === true,
    createdAt: integer(raw.createdAt),
    updatedAt: integer(raw.updatedAt),
    deletedAt: optionalInteger(raw.deletedAt),
  };
}

function parseSection(raw: Raw): SectionRecord {
  return {
    id: id(raw.id),
    docId: id(raw.docId),
    order: integer(raw.order),
    markdown: markdown(raw.markdown),
    updatedAt: integer(raw.updatedAt),
  };
}

function parseAnnotation(raw: Raw): AnnotationRecord {
  const anchor = object(raw.anchor);
  return {
    id: id(raw.id),
    docId: id(raw.docId),
    sectionId: id(raw.sectionId),
    anchor: {
      start: integer(anchor.start),
      end: integer(anchor.end),
      quote: text(anchor.quote, MAX_QUOTE_LENGTH),
      prefix: text(anchor.prefix, MAX_CONTEXT_LENGTH),
      suffix: text(anchor.suffix, MAX_CONTEXT_LENGTH),
    },
    note: text(raw.note, MAX_NOTE_LENGTH),
    color: oneOf(raw.color, COLORS),
    status: oneOf(raw.status, STATUSES),
    createdAt: integer(raw.createdAt),
    updatedAt: integer(raw.updatedAt),
    deletedAt: optionalInteger(raw.deletedAt),
  };
}

function parseProgress(raw: Raw): ProgressRecord {
  return {
    docId: id(raw.docId),
    sectionId: id(raw.sectionId),
    offset: fraction(raw.offset),
    updatedAt: integer(raw.updatedAt),
  };
}

// Invalid records are reported back instead of failing the batch, so the client keeps them queued.
export function parseSyncPayload(body: unknown): SyncPayload | null {
  if (typeof body !== 'object' || body === null) return null;
  const source = body as Raw;
  const rejected: string[] = [];

  const parseAll = <T>(entity: string, items: unknown, idKey: string, parse: (raw: Raw) => T) => {
    const parsed: T[] = [];
    for (const item of Array.isArray(items) ? items : []) {
      try {
        parsed.push(parse(object(item)));
      } catch (err) {
        if (!(err instanceof InvalidField)) throw err;
        rejected.push(`${entity}:${String((item as Raw | null)?.[idKey])}`);
      }
    }
    return parsed;
  };

  return {
    folders: parseAll('folder', source.folders, 'id', parseFolder),
    docs: parseAll('doc', source.docs, 'id', parseDoc),
    sections: parseAll('section', source.sections, 'id', parseSection),
    annotations: parseAll('annotation', source.annotations, 'id', parseAnnotation),
    progress: parseAll('progress', source.progress, 'docId', parseProgress),
    rejected,
  };
}
