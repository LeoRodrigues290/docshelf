import { createId } from '@/lib/db/id';
import { sanitizeAndConvertHtml } from './htmlToMarkdown';
import {
  extFromMime,
  readFileAsArrayBuffer,
  SAFE_IMAGE_MIME_TYPES,
  stripExtension,
  type ConversionProgressCallback,
  type ConversionResult,
  type ConvertedAsset,
  type ConvertedSection,
} from './types';

const MAX_EPUB_ENTRIES = 2_000;
const MAX_EPUB_UNCOMPRESSED_BYTES = 60 * 1024 * 1024;

export function resolveZipPath(baseDir: string, relative: string): string | null {
  const cleanRel = relative.split('#')[0]?.split('?')[0] ?? '';
  const combined = baseDir ? `${baseDir}/${cleanRel}` : cleanRel;
  const parts = combined.split('/');
  const resolved: string[] = [];

  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (resolved.length === 0) return null;
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function dirOf(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(0, idx) : '';
}

function guessImageMime(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'gif':
      return 'image/gif';
    case 'avif':
      return 'image/avif';
    default:
      return '';
  }
}

export async function convertEpubFile(
  file: File,
  docId: string,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  onProgress?.(0.1, 'Unpacking EPUB');
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await readFileAsArrayBuffer(file));

  const entryNames = Object.keys(zip.files);
  if (entryNames.length > MAX_EPUB_ENTRIES) {
    throw new Error('EPUB archive contains too many entries');
  }

  let totalBytes = 0;
  const readTextSafe = async (zipPath: string): Promise<string | null> => {
    const entry = zip.file(zipPath);
    if (!entry) return null;
    const text = await entry.async('string');
    totalBytes += text.length * 2;
    if (totalBytes > MAX_EPUB_UNCOMPRESSED_BYTES) {
      throw new Error('EPUB uncompressed content exceeds safety limit');
    }
    return text;
  };

  const containerXml = await readTextSafe('META-INF/container.xml');
  if (!containerXml) {
    throw new Error('Invalid EPUB: missing META-INF/container.xml');
  }

  const parser = new DOMParser();
  const containerDoc = parser.parseFromString(containerXml, 'application/xml');
  const opfPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path');
  if (!opfPath) {
    throw new Error('Invalid EPUB: missing OPF rootfile');
  }

  const opfXml = await readTextSafe(opfPath);
  if (!opfXml) {
    throw new Error('Invalid EPUB: OPF manifest not found');
  }

  const opfDoc = parser.parseFromString(opfXml, 'application/xml');
  const opfDir = dirOf(opfPath);

  const titleEl = opfDoc.getElementsByTagNameNS('*', 'title')[0] ?? opfDoc.querySelector('title');
  const bookTitle = titleEl?.textContent?.trim() || stripExtension(file.name);

  const manifest = new Map<string, { href: string; mediaType: string }>();
  for (const item of Array.from(opfDoc.querySelectorAll('manifest > item'))) {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    const mediaType = item.getAttribute('media-type') ?? '';
    if (id && href) {
      manifest.set(id, { href: decodeURIComponent(href), mediaType });
    }
  }

  const spineIds = Array.from(opfDoc.querySelectorAll('spine > itemref'))
    .map((el) => el.getAttribute('idref'))
    .filter((id): id is string => Boolean(id));

  const assets: ConvertedAsset[] = [];
  const assetKeyByZipPath = new Map<string, string>();
  const sections: ConvertedSection[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < spineIds.length; i++) {
    const item = manifest.get(spineIds[i]!);
    if (!item) continue;
    const chapterZipPath = resolveZipPath(opfDir, item.href);
    if (!chapterZipPath) continue;

    const rawXhtml = await readTextSafe(chapterZipPath);
    if (!rawXhtml) continue;

    const chapterDir = dirOf(chapterZipPath);
    const htmlDoc = parser.parseFromString(rawXhtml, 'text/html');
    const imgs = Array.from(htmlDoc.querySelectorAll('img'));

    for (const img of imgs) {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('http:') || src.startsWith('https:') || src.startsWith('data:')) {
        continue;
      }
      const imgZipPath = resolveZipPath(chapterDir, decodeURIComponent(src));
      if (!imgZipPath) {
        img.removeAttribute('src');
        continue;
      }

      let assetKey = assetKeyByZipPath.get(imgZipPath);
      if (!assetKey) {
        const mime = guessImageMime(imgZipPath);
        const imgEntry = zip.file(imgZipPath);
        if (imgEntry && SAFE_IMAGE_MIME_TYPES.has(mime)) {
          const bytes = await imgEntry.async('uint8array');
          totalBytes += bytes.byteLength;
          if (totalBytes <= MAX_EPUB_UNCOMPRESSED_BYTES) {
            assetKey = `docs/${docId}/assets/${createId()}.${extFromMime(mime)}`;
            assets.push({
              key: assetKey,
              blob: new Blob([bytes.slice()], { type: mime }),
              mimeType: mime,
            });
            assetKeyByZipPath.set(imgZipPath, assetKey);
          }
        }
      }

      if (assetKey) {
        img.setAttribute('src', `docshelf-asset://${assetKey}`);
      } else {
        img.removeAttribute('src');
      }
    }

    const bodyHtml = htmlDoc.body?.innerHTML ?? rawXhtml;
    const markdown = sanitizeAndConvertHtml(bodyHtml);
    if (!markdown) continue;

    const heading =
      htmlDoc.querySelector('h1, h2, h3')?.textContent?.trim() ||
      htmlDoc.querySelector('title')?.textContent?.trim() ||
      `Chapter ${sections.length + 1}`;

    sections.push({ title: heading, markdown });
    onProgress?.(
      0.2 + ((i + 1) / Math.max(1, spineIds.length)) * 0.78,
      `Chapter ${i + 1}/${spineIds.length}`,
    );

    // Yield to keep UI responsive on large books.
    await new Promise((r) => setTimeout(r, 0));
  }

  if (sections.length === 0) {
    warnings.push('No readable chapters were found in this EPUB.');
    sections.push({ title: bookTitle, markdown: '' });
  }

  onProgress?.(1, 'Done');
  return {
    title: bookTitle,
    sourceType: 'epub',
    sections,
    assets,
    warnings,
  };
}
