import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import { readFileAsArrayBuffer } from '@/lib/convert/types';

const RESOURCES_URL = '/pdfjs';

export async function openPdf(file: Blob): Promise<PDFDocumentLoadingTask> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  return pdfjs.getDocument({
    data: new Uint8Array(await readFileAsArrayBuffer(file)),
    cMapUrl: `${RESOURCES_URL}/cmaps/`,
    cMapPacked: true,
    iccUrl: `${RESOURCES_URL}/iccs/`,
    standardFontDataUrl: `${RESOURCES_URL}/standard_fonts/`,
    wasmUrl: `${RESOURCES_URL}/wasm/`,
  });
}
