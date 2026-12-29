import type { SourceType } from '@/lib/db/types';

export interface ConvertedSection {
  title: string;
  markdown: string;
}

export interface ConvertedAsset {
  key: string;
  blob: Blob;
  mimeType: string;
}

export interface ConversionResult {
  title: string;
  sourceType: SourceType;
  sections: ConvertedSection[];
  assets: ConvertedAsset[];
  warnings: string[];
}

export type ConversionProgressCallback = (fraction: number, stage: string) => void;

export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = new Set(['md', 'markdown', 'pdf', 'docx', 'epub']);

export function detectSourceType(filename: string): SourceType | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'epub') return 'epub';
  return null;
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export const SAFE_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export function extFromMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/avif':
      return 'avif';
    default:
      return 'bin';
  }
}

export function readFileAsText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read text'));
    reader.readAsText(blob);
  });
}

export function readFileAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read binary data'));
    reader.readAsArrayBuffer(blob);
  });
}
