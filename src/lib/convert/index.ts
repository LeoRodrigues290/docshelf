import { convertDocxFile } from './convertDocx';
import { convertEpubFile } from './convertEpub';
import { convertMarkdownFile } from './convertMarkdown';
import { convertPdfFile } from './convertPdf';
import {
  detectSourceType,
  MAX_FILE_SIZE_BYTES,
  type ConversionProgressCallback,
  type ConversionResult,
} from './types';

export async function convertFile(
  file: File,
  docId: string,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`File "${file.name}" exceeds the 100 MB limit`);
  }

  const sourceType = detectSourceType(file.name);
  if (!sourceType) {
    throw new Error(`Unsupported file format: "${file.name}"`);
  }

  switch (sourceType) {
    case 'md':
      return convertMarkdownFile(file, onProgress);
    case 'docx':
      return convertDocxFile(file, docId, onProgress);
    case 'epub':
      return convertEpubFile(file, docId, onProgress);
    case 'pdf':
      return convertPdfFile(file, onProgress);
  }
}
