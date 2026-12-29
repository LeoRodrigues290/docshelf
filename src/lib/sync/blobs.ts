import { parseBlobKey } from '@/lib/db/blobKeys';
import { getBlob, getMeta, putBlob } from '@/lib/db/repositories';
import { apiFetch } from './api';
import { CURSOR_KEY } from './cursor';

const downloads = new Map<string, Promise<Blob | undefined>>();

async function download(key: string): Promise<Blob | undefined> {
  const owner = parseBlobKey(key);
  const hasSynced = (await getMeta<number>(CURSOR_KEY)) !== undefined;
  if (!owner || !hasSynced || navigator.onLine === false) return undefined;

  try {
    const response = await apiFetch(`/api/blobs/${key}`);
    const blob = await response.blob();
    await putBlob({
      ...owner,
      key,
      blob,
      mimeType: blob.type,
      size: blob.size,
      createdAt: Date.now(),
    });
    return blob;
  } catch {
    return undefined;
  }
}

// Reads a file from this device, falling back to the server copy (kept locally afterwards).
export async function resolveBlob(key: string): Promise<Blob | undefined> {
  const stored = await getBlob(key);
  if (stored) return stored.blob;

  let pending = downloads.get(key);
  if (!pending) {
    pending = download(key).finally(() => downloads.delete(key));
    downloads.set(key, pending);
  }
  return pending;
}
