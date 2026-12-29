import { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { Button } from '@/components/ui/Button';
import { originalBlobKey } from '@/lib/db/blobKeys';
import type { Doc } from '@/lib/db/types';
import { openPdf } from '@/lib/pdf';
import { resolveBlob } from '@/lib/sync/blobs';
import styles from './OriginalPdfViewer.module.css';

const PRERENDERED_PAGES = 2;
const RENDER_MARGIN = '1200px 0px';
const MAX_PIXEL_RATIO = 2;
const MAX_PAGE_WIDTH = 920;
const PAGE_CARD_PADDING = 16;
const DEFAULT_PAGE_RATIO = 1.35;

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
}

function PdfPageCanvas({ pdf, pageNumber, targetWidth }: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isNearViewport, setIsNearViewport] = useState(pageNumber <= PRERENDERED_PAGES);
  const [ratio, setRatio] = useState(DEFAULT_PAGE_RATIO);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsNearViewport(Boolean(entry?.isIntersecting)),
      { rootMargin: RENDER_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isNearViewport || !canvas) return;

    let cancelled = false;
    let page: PDFPageProxy | null = null;
    let renderTask: ReturnType<PDFPageProxy['render']> | null = null;

    const renderPage = async () => {
      page = await pdf.getPage(pageNumber);
      if (cancelled) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: targetWidth / baseViewport.width });
      const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      setRatio(viewport.height / viewport.width);

      canvas.width = Math.floor(viewport.width * pixelRatio);
      canvas.height = Math.floor(viewport.height * pixelRatio);
      renderTask = page.render({
        canvas,
        viewport,
        transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
      });
      await renderTask.promise;
    };

    renderPage().catch((err: unknown) => {
      if (!cancelled) console.error(`Failed to render PDF page ${pageNumber}`, err);
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      page?.cleanup();
      // Zeroing the canvas releases its backing memory right away, which mobile browsers need.
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [pdf, pageNumber, targetWidth, isNearViewport]);

  return (
    <div ref={wrapperRef} className={styles.pageCard}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: targetWidth, height: Math.round(targetWidth * ratio) }}
        role="img"
        aria-label={`Page ${pageNumber}`}
      />
      <span className={styles.pageNum}>Page {pageNumber}</span>
    </div>
  );
}

interface OriginalPdfViewerProps {
  doc: Pick<Doc, 'id' | 'sourceType'>;
}

export function OriginalPdfViewer({ doc }: OriginalPdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState<number | null>(null);
  const blobKey = originalBlobKey(doc);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setContainerWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | null = null;
    setPdf(null);
    setError(null);

    const load = async () => {
      const blob = await resolveBlob(blobKey);
      if (!active) return;
      if (!blob) {
        setError(
          'The original PDF is not on this device yet. Sync the device where it was imported, then try again.',
        );
        return;
      }
      task = await openPdf(blob);
      const loaded = await task.promise;
      if (active) setPdf(loaded);
    };

    load().catch((err: unknown) => {
      if (active) setError(err instanceof Error ? err.message : 'Failed to load PDF');
    });

    return () => {
      active = false;
      void task?.destroy();
    };
  }, [blobKey]);

  const pageWidth = containerWidth
    ? Math.round(Math.min(MAX_PAGE_WIDTH, containerWidth - PAGE_CARD_PADDING) * zoom)
    : 0;

  return (
    <div ref={containerRef} className={styles.container}>
      {error ? (
        <div className={styles.message} role="alert">
          {error}
        </div>
      ) : !pdf || pageWidth <= 0 ? (
        <div className={styles.message}>Loading original PDF...</div>
      ) : (
        <>
          <div className={styles.controls}>
            <span className={styles.info}>{pdf.numPages} pages (read-only original)</span>
            <div className={styles.zoomGroup}>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
              >
                <ZoomOut size={16} />
              </Button>
              <span className={styles.zoomValue}>{Math.round(zoom * 100)}%</span>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
              >
                <ZoomIn size={16} />
              </Button>
            </div>
          </div>

          <div className={styles.pages}>
            {Array.from({ length: pdf.numPages }, (_, i) => (
              <PdfPageCanvas key={i + 1} pdf={pdf} pageNumber={i + 1} targetWidth={pageWidth} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
