import type { Doc, StoredBlob } from './types';

export function originalBlobKey(doc: Pick<Doc, 'id' | 'sourceType'>): string {
  return `originals/${doc.id}.${doc.sourceType}`;
}

export function parseBlobKey(key: string): Pick<StoredBlob, 'docId' | 'kind'> | null {
  const original = /^originals\/([\w-]+)\.\w+$/.exec(key);
  if (original) return { docId: original[1]!, kind: 'original' };
  const asset = /^docs\/([\w-]+)\/assets\/[\w-]+\.\w+$/.exec(key);
  if (asset) return { docId: asset[1]!, kind: 'asset' };
  return null;
}
