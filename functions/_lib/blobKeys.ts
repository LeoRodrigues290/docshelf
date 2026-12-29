const CONTENT_TYPES: Record<string, string> = {
  md: 'text/markdown; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  epub: 'application/epub+zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

const ORIGINAL_KEY = /^originals\/[\w-]{1,64}\.(md|pdf|docx|epub)$/;
const ASSET_KEY = /^docs\/[\w-]{1,64}\/assets\/[\w-]{1,64}\.(png|jpg|webp|gif|avif)$/;

export interface BlobKeyInfo {
  contentType: string;
  isOriginal: boolean;
}

// The content type comes from the allowlisted extension, never from what the client declares.
export function describeBlobKey(key: string): BlobKeyInfo | null {
  const original = ORIGINAL_KEY.exec(key);
  const extension = (original ?? ASSET_KEY.exec(key))?.[1];
  if (!extension) return null;
  return { contentType: CONTENT_TYPES[extension]!, isOriginal: Boolean(original) };
}

export async function deleteDocBlobs(bucket: R2Bucket, docId: string): Promise<void> {
  for (const prefix of [`originals/${docId}.`, `docs/${docId}/`]) {
    let listing: R2Objects;
    do {
      listing = await bucket.list({ prefix });
      if (listing.objects.length > 0) await bucket.delete(listing.objects.map((o) => o.key));
    } while (listing.truncated);
  }
}
