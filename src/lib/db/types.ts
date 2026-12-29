export type SourceType = 'md' | 'pdf' | 'docx' | 'epub';
export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type AnnotationStatus = 'anchored' | 'orphaned';

export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface SectionMeta {
  id: string;
  title: string;
}

export interface Doc {
  id: string;
  folderId: string | null;
  title: string;
  sourceType: SourceType;
  originalName: string;
  originalSize: number;
  contentVersion: number;
  sections: SectionMeta[];
  hasOriginal: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface Section {
  id: string;
  docId: string;
  order: number;
  markdown: string;
  updatedAt: number;
}

export interface TextAnchor {
  start: number;
  end: number;
  quote: string;
  prefix: string;
  suffix: string;
}

export interface Annotation {
  id: string;
  docId: string;
  sectionId: string;
  anchor: TextAnchor;
  note: string;
  color: HighlightColor;
  status: AnnotationStatus;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export interface ReadingProgress {
  docId: string;
  sectionId: string;
  offset: number;
  updatedAt: number;
}

export interface StoredBlob {
  key: string;
  docId: string;
  kind: 'original' | 'asset';
  mimeType: string;
  blob: Blob;
  size: number;
  createdAt: number;
}

export type SyncEntityType = 'folder' | 'doc' | 'section' | 'annotation' | 'progress' | 'blob';

export interface OutboxEntry {
  id: string;
  entity: SyncEntityType;
  entityId: string;
  op: 'upsert' | 'delete';
  timestamp: number;
}

export interface MetaRecord {
  key: string;
  value: string | number;
}
