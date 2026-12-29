import {
  readFileAsArrayBuffer,
  stripExtension,
  type ConversionProgressCallback,
  type ConversionResult,
  type ConvertedSection,
} from './types';

export interface PdfLine {
  text: string;
  fontSize: number;
  y: number;
}

export interface PdfPageText {
  pageNumber: number;
  lines: PdfLine[];
}

const PAGES_PER_SECTION = 15;

function median(values: number[]): number {
  if (values.length === 0) return 12;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 12) + (sorted[mid] ?? 12)) / 2
    : (sorted[mid] ?? 12);
}

function normalizeHeaderKey(text: string): string {
  return text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
}

function isStandalonePageNumber(text: string): boolean {
  return /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i.test(text.trim());
}

export function buildMarkdownFromPdfPages(
  pages: PdfPageText[],
  fallbackTitle: string,
): { title: string; sections: ConvertedSection[]; warnings: string[] } {
  const warnings: string[] = [];
  const totalChars = pages.reduce(
    (sum, p) => sum + p.lines.reduce((s, l) => s + l.text.trim().length, 0),
    0,
  );
  const avgCharsPerPage = pages.length > 0 ? totalChars / pages.length : 0;

  if (pages.length > 0 && avgCharsPerPage < 20) {
    warnings.push(
      'This PDF appears to contain scanned images without extractable text. Use Original view to read it.',
    );
    return {
      title: fallbackTitle,
      sections: [
        {
          title: fallbackTitle,
          markdown:
            '> This PDF appears to be image-based and has minimal selectable text. Switch to **Original** view in the reader toolbar to read the original pages.',
        },
      ],
      warnings,
    };
  }

  const allFontSizes: number[] = [];
  const topLineFreq = new Map<string, number>();
  const bottomLineFreq = new Map<string, number>();

  for (const page of pages) {
    const nonEmpty = page.lines.filter((l) => l.text.trim().length > 0);
    for (const line of nonEmpty) {
      if (line.fontSize > 0) allFontSizes.push(line.fontSize);
    }
    const first = nonEmpty[0];
    const last = nonEmpty[nonEmpty.length - 1];
    if (first && first.text.length < 120) {
      const k = normalizeHeaderKey(first.text);
      topLineFreq.set(k, (topLineFreq.get(k) ?? 0) + 1);
    }
    if (last && last !== first && last.text.length < 120) {
      const k = normalizeHeaderKey(last.text);
      bottomLineFreq.set(k, (bottomLineFreq.get(k) ?? 0) + 1);
    }
  }

  const bodySize = median(allFontSizes);
  const repeatThreshold = Math.max(3, Math.floor(pages.length * 0.4));

  const sections: ConvertedSection[] = [];
  let currentTitle = fallbackTitle;
  let currentBlocks: string[] = [];
  let pageCountInSection = 0;

  const flushSection = () => {
    const md = currentBlocks.join('\n\n').trim();
    if (md) {
      sections.push({ title: currentTitle, markdown: md });
    }
    currentBlocks = [];
    pageCountInSection = 0;
  };

  for (const page of pages) {
    const nonEmpty = page.lines.filter((l) => l.text.trim().length > 0);
    const cleaned = nonEmpty.filter((line, idx) => {
      const trimmed = line.text.trim();
      if (isStandalonePageNumber(trimmed)) return false;
      const key = normalizeHeaderKey(trimmed);
      if (idx === 0 && (topLineFreq.get(key) ?? 0) >= repeatThreshold) return false;
      if (idx === nonEmpty.length - 1 && (bottomLineFreq.get(key) ?? 0) >= repeatThreshold) {
        return false;
      }
      return true;
    });

    let paragraph = '';
    let prevY: number | null = null;

    const flushParagraph = () => {
      if (paragraph.trim()) {
        currentBlocks.push(paragraph.trim());
        paragraph = '';
      }
    };

    for (const line of cleaned) {
      const text = line.text.trim();
      const ratio = bodySize > 0 ? line.fontSize / bodySize : 1;

      if (ratio >= 1.65 && text.length <= 140) {
        flushParagraph();
        if (currentBlocks.length > 0) {
          flushSection();
        }
        currentTitle = text;
        currentBlocks.push(`# ${text}`);
        prevY = line.y;
        continue;
      }

      if (ratio >= 1.3 && text.length <= 140) {
        flushParagraph();
        currentBlocks.push(`## ${text}`);
        prevY = line.y;
        continue;
      }

      const verticalGap = prevY !== null ? Math.abs(prevY - line.y) : 0;
      const isNewParagraph = prevY !== null && verticalGap > bodySize * 1.85;
      const isListLine = /^([•\-*–]|\d+[.)])\s+/.test(text);

      if (isNewParagraph || isListLine) {
        flushParagraph();
      }

      if (!paragraph) {
        paragraph = text.replace(/^[•–]\s+/, '- ');
      } else if (paragraph.endsWith('-') && /^[a-z]/.test(text)) {
        paragraph = paragraph.slice(0, -1) + text;
      } else {
        paragraph = `${paragraph} ${text}`;
      }
      prevY = line.y;
    }

    flushParagraph();
    pageCountInSection += 1;

    if (pageCountInSection >= PAGES_PER_SECTION && page.pageNumber < pages.length) {
      flushSection();
      currentTitle = `Pages ${page.pageNumber + 1}–${Math.min(
        pages.length,
        page.pageNumber + PAGES_PER_SECTION,
      )}`;
    }
  }

  flushSection();

  if (sections.length === 0) {
    sections.push({ title: fallbackTitle, markdown: '' });
  }

  return {
    title: sections[0]?.title || fallbackTitle,
    sections,
    warnings,
  };
}

export async function convertPdfFile(
  file: File,
  onProgress?: ConversionProgressCallback,
): Promise<ConversionResult> {
  onProgress?.(0.05, 'Loading PDF engine');
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();

  const data = new Uint8Array(await readFileAsArrayBuffer(file));
  const loadingTask = pdfjs.getDocument({ data });
  const pdfDoc = await loadingTask.promise;

  try {
    const pages: PdfPageText[] = [];
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      const lines: PdfLine[] = [];
      let currentLineText = '';
      let currentY: number | null = null;
      let currentSize = 12;

      const pushLine = () => {
        if (currentLineText.trim()) {
          lines.push({
            text: currentLineText.replace(/\s+/g, ' ').trim(),
            fontSize: currentSize,
            y: currentY ?? 0,
          });
        }
        currentLineText = '';
      };

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const str = item.str;
        const transform = item.transform as number[];
        const y = transform[5] ?? 0;
        const size = Math.abs(transform[3] ?? transform[0] ?? 12);

        if (currentY !== null && Math.abs(y - currentY) > Math.max(3, size * 0.45)) {
          pushLine();
        }
        if (!currentLineText) {
          currentY = y;
          currentSize = size;
        }
        currentLineText += str;
        if (item.hasEOL) {
          pushLine();
          currentY = null;
        }
      }
      pushLine();
      pages.push({ pageNumber: pageNum, lines });

      onProgress?.(
        0.1 + (pageNum / Math.max(1, pdfDoc.numPages)) * 0.85,
        `Page ${pageNum}/${pdfDoc.numPages}`,
      );
    }

    const fallbackTitle = stripExtension(file.name);
    const { title, sections, warnings } = buildMarkdownFromPdfPages(pages, fallbackTitle);
    onProgress?.(1, 'Done');
    return {
      title,
      sourceType: 'pdf',
      sections,
      assets: [],
      warnings,
    };
  } finally {
    await loadingTask.destroy();
  }
}
