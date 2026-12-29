import { createId } from '@/lib/db/id';
import { sanitizeAndConvertHtml } from './htmlToMarkdown';
import { splitMarkdownIntoSections } from './sectionSplitter';
import {
  extFromMime,
  readFileAsArrayBuffer,
  SAFE_IMAGE_MIME_TYPES,
  stripExtension,
  type ConversionProgressCallback,
  type ConversionResult,
  type ConvertedAsset,
} from './types';

export async function convertDocxFile(
  file: File,
  docId: string,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  onProgress?.(0.15, 'Loading DOCX parser');
  const mammoth = await import('mammoth');

  onProgress?.(0.35, 'Extracting document content');
  const arrayBuffer = await readFileAsArrayBuffer(file);
  const assets: ConvertedAsset[] = [];
  const warnings: string[] = [];

  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        if (!SAFE_IMAGE_MIME_TYPES.has(image.contentType)) {
          return { src: '' };
        }
        const base64 = await image.read('base64');
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const ext = extFromMime(image.contentType);
        const key = `docs/${docId}/assets/${createId()}.${ext}`;
        assets.push({
          key,
          blob: new Blob([bytes], { type: image.contentType }),
          mimeType: image.contentType,
        });
        return { src: `docshelf-asset://${key}` };
      }),
    },
  );

  for (const msg of result.messages) {
    if (msg.type === 'warning') warnings.push(msg.message);
  }

  onProgress?.(0.75, 'Converting to Markdown');
  const markdown = sanitizeAndConvertHtml(result.value);
  const fallbackTitle = stripExtension(file.name);
  const { title, sections } = splitMarkdownIntoSections(markdown, fallbackTitle);

  onProgress?.(1, 'Done');
  return {
    title,
    sourceType: 'docx',
    sections,
    assets,
    warnings,
  };
}
