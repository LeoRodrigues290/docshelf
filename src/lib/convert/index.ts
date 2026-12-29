import type { SourceType } from '@/lib/db/types';
import { convertDocxFile } from './convertDocx';
import { convertEpubFile } from './convertEpub';
import { convertMarkdownFile } from './convertMarkdown';
import { convertPdfFile } from './convertPdf';
import { splitOversizedSections } from './sectionSplitter';
import {
  detectSourceType,
  MAX_FILE_SIZE_MB,
  type ConversionProgressCallback,
  type ConversionResult,
} from './types';

export async function convertFile(
  file: File,
  docId: string,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
    throw new Error(`File "${file.name}" exceeds the ${MAX_FILE_SIZE_MB} MB limit`);
  }

  const sourceType = detectSourceType(file.name);
  if (!sourceType) {
    throw new Error(`Unsupported file format: "${file.name}"`);
  }

  const result = await convertByType(file, sourceType, docId, onProgress);
  return { ...result, sections: splitOversizedSections(result.sections) };
}

function convertByType(
  file: File,
  sourceType: SourceType,
  docId: string,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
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
