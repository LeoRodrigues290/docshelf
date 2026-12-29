import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Annotation,
  Doc,
  Folder,
  MetaRecord,
  OutboxEntry,
  ReadingProgress,
  Section,
  StoredBlob,
} from './types';

export const DB_NAME = 'docshelf';
export const DB_VERSION = 1;

export interface DocShelfDB extends DBSchema {
  folders: {
    key: string;
    value: Folder;
    indexes: {
      'by-parent': string;
      'by-updated': number;
    };
  };
  docs: {
    key: string;
    value: Doc;
    indexes: {
      'by-folder': string;
      'by-updated': number;
    };
  };
  sections: {
    key: string;
    value: Section;
    indexes: {
      'by-doc': string;
    };
  };
  annotations: {
    key: string;
    value: Annotation;
    indexes: {
      'by-doc': string;
      'by-section': string;
      'by-updated': number;
    };
  };
  progress: {
    key: string;
    value: ReadingProgress;
  };
  blobs: {
    key: string;
    value: StoredBlob;
    indexes: {
      'by-doc': string;
    };
  };
  outbox: {
    key: string;
    value: OutboxEntry;
    indexes: {
      'by-timestamp': number;
    };
  };
  meta: {
    key: string;
    value: MetaRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<DocShelfDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<DocShelfDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DocShelfDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('folders')) {
          const store = db.createObjectStore('folders', { keyPath: 'id' });
          store.createIndex('by-parent', 'parentId');
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('docs')) {
          const store = db.createObjectStore('docs', { keyPath: 'id' });
          store.createIndex('by-folder', 'folderId');
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('sections')) {
          const store = db.createObjectStore('sections', { keyPath: 'id' });
          store.createIndex('by-doc', 'docId');
        }
        if (!db.objectStoreNames.contains('annotations')) {
          const store = db.createObjectStore('annotations', { keyPath: 'id' });
          store.createIndex('by-doc', 'docId');
          store.createIndex('by-section', 'sectionId');
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('progress')) {
          db.createObjectStore('progress', { keyPath: 'docId' });
        }
        if (!db.objectStoreNames.contains('blobs')) {
          const store = db.createObjectStore('blobs', { keyPath: 'key' });
          store.createIndex('by-doc', 'docId');
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const store = db.createObjectStore('outbox', { keyPath: 'id' });
          store.createIndex('by-timestamp', 'timestamp');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function closeDB(): Promise<void> {
  const db = await dbPromise;
  db?.close();
  dbPromise = null;
}

export async function resetDBForTests(): Promise<void> {
  await closeDB();
  await deleteDB(DB_NAME);
}
