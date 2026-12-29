import { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Button } from '@/components/ui/Button';
import { readFileAsArrayBuffer } from '@/lib/convert/types';
import { getOriginalBlob } from '@/lib/db/repositories';
import type { Doc } from '@/lib/db/types';
import styles from './OriginalPdfViewer.module.css';

interface PdfPageCanvasProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
}

function PdfPageCanvas({ pdf, pageNumber, targetWidth }: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 2);
  const [height, setHeight] = useState(Math.round(targetWidth * 1.35));

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
        }
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    void pdf.getPage(pageNumber).then(async (page) => {
      if (cancelled) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const cssScale = Math.max(0.3, targetWidth / baseViewport.width);
      const viewport = page.getViewport({ scale: cssScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      setHeight(Math.round(viewport.height));

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      renderTask = page.render({ canvasContext: ctx, viewport, canvas });
      try {
        await renderTask.promise;
      } catch {
        // Ignore cancelled renders when zooming or unmounting.
      }
    });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, targetWidth, visible]);

  return (
    <div ref={wrapperRef} className={styles.pageCard} style={{ minHeight: height }}>
      <canvas ref={canvasRef} className={styles.canvas} />
      <span className={styles.pageNum}>Page {pageNumber}</span>
    </div>
  );
}

interface OriginalPdfViewerProps {
  doc: Doc;
}

export function OriginalPdfViewer({ doc }: OriginalPdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(760);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 200) {
        setContainerWidth(Math.min(920, Math.floor(width - 16)));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let destroyTask: (() => Promise<void>) | null = null;

    void (async () => {
      try {
        const stored = await getOriginalBlob(doc);
        if (!stored) {
          if (active) setError('Original PDF file is not available locally.');
          return;
        }
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();
        const data = new Uint8Array(await readFileAsArrayBuffer(stored.blob));
        const task = pdfjs.getDocument({ data });
        destroyTask = () => task.destroy();
        const loaded = await task.promise;
        if (active) {
          setPdf(loaded);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load PDF');
        }
      }
    })();

    return () => {
      active = false;
      void destroyTask?.();
    };
  }, [doc]);

  if (error) {
    return <div className={styles.message}>{error}</div>;
  }

  if (!pdf) {
    return <div className={styles.message}>Loading original PDF...</div>;
  }

  const pageWidth = Math.round(containerWidth * zoom);

  return (
    <div ref={containerRef} className={styles.container}>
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
    </div>
  );
}
