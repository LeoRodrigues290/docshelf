import { splitMarkdownIntoSections } from './sectionSplitter';
import {
  readFileAsText,
  stripExtension,
  type ConversionProgressCallback,
  type ConversionResult,
} from './types';

export async function convertMarkdownFile(
  file: File,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  onProgress?.(0.3, 'Reading Markdown');
  const text = await readFileAsText(file);
  onProgress?.(0.8, 'Splitting sections');
  const fallbackTitle = stripExtension(file.name);
  const { title, sections } = splitMarkdownIntoSections(text, fallbackTitle);
  onProgress?.(1, 'Done');
  return {
    title,
    sourceType: 'md',
    sections,
    assets: [],
    warnings: [],
  };
}
