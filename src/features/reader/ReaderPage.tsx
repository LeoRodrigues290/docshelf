import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileEdit,
  Highlighter,
  ListTree,
  X,
} from 'lucide-react';
import { Layout } from '@/app/Layout';
import { Button } from '@/components/ui/Button';
import { AnnotationsPanel } from '@/features/annotations/AnnotationsPanel';
import { HighlightPopover } from '@/features/annotations/HighlightPopover';
import { SelectionToolbar } from '@/features/annotations/SelectionToolbar';
import { useSync } from '@/features/sync/SyncContext';
import { useIsTouchDevice, useTextSelection } from '@/hooks/useTextSelection';
import { createRehypeHighlightsPlugin } from '@/lib/anchoring/rehypeHighlights';
import { originalBlobKey } from '@/lib/db/blobKeys';
import {
  createAnnotation,
  deleteAnnotation,
  getDoc,
  getDocSections,
  getProgress,
  listAnnotationsByDoc,
  saveProgress,
  updateAnnotation,
} from '@/lib/db/repositories';
import type { Annotation, Doc, HighlightColor, Section, TextAnchor } from '@/lib/db/types';
import { downloadBlob, downloadMarkdown } from '@/lib/download';
import { resolveBlob } from '@/lib/sync/blobs';
import { MarkdownSection } from './MarkdownSection';
import { OriginalPdfViewer } from './OriginalPdfViewer';
import styles from './ReaderPage.module.css';

function closestMark(target: EventTarget): HTMLElement | null {
  return (target as HTMLElement).closest<HTMLElement>('mark[data-annotation-id]');
}

export function ReaderPage() {
  const { docId } = useParams<{ docId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isTouch = useIsTouchDevice();
  const { revision } = useSync();

  const [doc, setDoc] = useState<Doc | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'reader' | 'original'>('reader');
  const [tocOpen, setTocOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [activeMarkEl, setActiveMarkEl] = useState<HTMLElement | null>(null);
  const [pinnedPopover, setPinnedPopover] = useState(false);
  const [pendingJumpId, setPendingJumpId] = useState<string | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const restoredOffsetRef = useRef<number | null>(null);

  const { selection, clearSelection } = useTextSelection(
    surfaceRef,
    activeSectionId ?? undefined,
    viewMode === 'reader' && !loading && !notFound,
  );

  const loadAnnotations = useCallback(async () => {
    if (!docId) return;
    const list = await listAnnotationsByDoc(docId);
    setAnnotations(list);
  }, [docId]);

  useEffect(() => {
    if (!docId) return;
    let active = true;
    setLoading(true);
    setNotFound(false);

    const paramSection = searchParams.get('section');
    const paramAnnotation = searchParams.get('annotation');

    void Promise.all([
      getDoc(docId),
      getDocSections(docId),
      getProgress(docId),
      listAnnotationsByDoc(docId),
    ]).then(([loadedDoc, loadedSections, prog, loadedAnnotations]) => {
      if (!active) return;
      if (!loadedDoc) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      setDoc(loadedDoc);
      setSections(loadedSections);
      setAnnotations(loadedAnnotations);

      const initialSection =
        paramSection && loadedSections.some((s) => s.id === paramSection)
          ? paramSection
          : prog && loadedSections.some((s) => s.id === prog.sectionId)
            ? prog.sectionId
            : (loadedSections[0]?.id ?? null);
      setActiveSectionId(initialSection);
      restoredOffsetRef.current = paramSection ? 0 : (prog?.offset ?? null);
      if (paramAnnotation) {
        setPendingJumpId(paramAnnotation);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [docId, searchParams]);

  // Changes merged from another device are shown without moving the reading position.
  useEffect(() => {
    if (!docId || revision === 0) return;
    let active = true;
    void Promise.all([getDoc(docId), getDocSections(docId), listAnnotationsByDoc(docId)]).then(
      ([latestDoc, latestSections, latestAnnotations]) => {
        if (!active) return;
        setNotFound(!latestDoc);
        setDoc(latestDoc ?? null);
        setSections(latestSections);
        setAnnotations(latestAnnotations);
        setActiveSectionId((current) =>
          latestSections.some((s) => s.id === current) ? current : (latestSections[0]?.id ?? null),
        );
      },
    );
    return () => {
      active = false;
    };
  }, [docId, revision]);

  useEffect(() => {
    if (loading || restoredOffsetRef.current === null || viewMode !== 'reader') return;
    const offset = restoredOffsetRef.current;
    restoredOffsetRef.current = null;
    if (offset > 0) {
      const scrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: Math.round(scrollable * offset), behavior: 'auto' });
    }
  }, [loading, activeSectionId, viewMode]);

  useEffect(() => {
    if (!pendingJumpId || loading || viewMode !== 'reader') return;
    const el = surfaceRef.current?.querySelector<HTMLElement>(
      `mark[data-annotation-id="${CSS.escape(pendingJumpId)}"]`,
    );
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setActiveAnnotationId(pendingJumpId);
      setActiveMarkEl(el);
      setPinnedPopover(true);
      setPendingJumpId(null);
    }
  }, [pendingJumpId, activeSectionId, loading, viewMode, annotations]);

  useEffect(() => {
    if (!docId || !activeSectionId || viewMode !== 'reader') return;
    let timer: number | null = null;
    const handleScroll = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        const offset = scrollable > 0 ? window.scrollY / scrollable : 0;
        void saveProgress(docId, activeSectionId, offset);
      }, 400);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [docId, activeSectionId, viewMode]);

  const activeIndex = useMemo(
    () => sections.findIndex((s) => s.id === activeSectionId),
    [sections, activeSectionId],
  );
  const activeSection = activeIndex >= 0 ? sections[activeIndex] : sections[0];

  const sectionAnnotations = useMemo(
    () => annotations.filter((a) => a.sectionId === activeSection?.id),
    [annotations, activeSection?.id],
  );

  const rehypePlugins = useMemo(
    () => [createRehypeHighlightsPlugin(sectionAnnotations)],
    [sectionAnnotations],
  );

  const activeAnnotation = useMemo(
    () => annotations.find((a) => a.id === activeAnnotationId) ?? null,
    [annotations, activeAnnotationId],
  );

  const selectSection = useCallback(
    (sectionId: string) => {
      setActiveSectionId(sectionId);
      setTocOpen(false);
      setActiveAnnotationId(null);
      setActiveMarkEl(null);
      setPinnedPopover(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (docId) {
        void saveProgress(docId, sectionId, 0);
      }
    },
    [docId],
  );

  const handleSaveNewAnnotation = async (
    anchor: TextAnchor,
    note: string,
    color: HighlightColor,
  ) => {
    if (!docId || !activeSection) return;
    await createAnnotation({
      docId,
      sectionId: activeSection.id,
      anchor,
      note,
      color,
    });
    await loadAnnotations();
  };

  const handleUpdateAnnotation = async (
    id: string,
    patch: { note: string; color: HighlightColor },
  ) => {
    await updateAnnotation(id, patch);
    await loadAnnotations();
  };

  const handleDeleteAnnotation = async (id: string) => {
    await deleteAnnotation(id);
    if (activeAnnotationId === id) {
      setActiveAnnotationId(null);
      setActiveMarkEl(null);
      setPinnedPopover(false);
    }
    await loadAnnotations();
  };

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    if (pinnedPopover || isTouch) return;
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      setActiveAnnotationId(null);
      setActiveMarkEl(null);
    }, 160);
  };

  const showAnnotation = (mark: HTMLElement, pinned: boolean) => {
    clearHoverTimer();
    setActiveAnnotationId(mark.getAttribute('data-annotation-id'));
    setActiveMarkEl(mark);
    setPinnedPopover(pinned);
  };

  const handleSurfaceMouseOver = (e: MouseEvent<HTMLDivElement>) => {
    if (isTouch || pinnedPopover) return;
    const mark = closestMark(e.target);
    if (mark) showAnnotation(mark, false);
  };

  const handleSurfaceMouseOut = (e: MouseEvent<HTMLDivElement>) => {
    if (closestMark(e.target)) scheduleHoverClose();
  };

  const handleSurfaceClick = (e: MouseEvent<HTMLDivElement>) => {
    const isSelectingText = window.getSelection()?.toString().trim();
    if (isSelectingText) return;
    const mark = closestMark(e.target);
    if (mark) showAnnotation(mark, true);
  };

  const handleSurfaceKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target as HTMLElement;
    if (!target.matches('mark[data-annotation-id]')) return;
    e.preventDefault();
    showAnnotation(target, true);
  };

  const handleJumpToAnnotation = (ann: Annotation) => {
    setViewMode('reader');
    if (ann.sectionId !== activeSection?.id) {
      setActiveSectionId(ann.sectionId);
    }
    setPendingJumpId(ann.id);
    if (window.innerWidth <= 1024) {
      setPanelOpen(false);
    }
  };

  const handleDownloadOriginal = async () => {
    if (!doc) return;
    setDownloadError(null);
    const blob = await resolveBlob(originalBlobKey(doc));
    if (blob) downloadBlob(blob, doc.originalName);
    else setDownloadError('The original file is not on this device. Connect and sync to get it.');
  };

  const backHref = doc?.folderId ? `/folder/${doc.folderId}` : '/';

  const headerActions = doc ? (
    <>
      {sections.length > 1 && viewMode === 'reader' ? (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setTocOpen((v) => !v)}
          aria-label="Table of contents"
          title="Table of contents"
        >
          <ListTree size={18} />
        </Button>
      ) : null}

      {viewMode === 'reader' ? (
        <Button
          variant={panelOpen ? 'secondary' : 'ghost'}
          size="sm"
          iconOnly
          onClick={() => setPanelOpen((v) => !v)}
          aria-label="Toggle annotations panel"
          title={`Annotations (${annotations.length})`}
        >
          <Highlighter size={18} />
        </Button>
      ) : null}

      <Button
        variant="ghost"
        size="sm"
        iconOnly
        onClick={() => navigate(`/doc/${doc.id}/edit`)}
        aria-label="Edit document"
        title="Edit Markdown"
      >
        <FileEdit size={18} />
      </Button>
    </>
  ) : null;

  return (
    <Layout headerActions={headerActions}>
      {loading ? (
        <div className={styles.stateBox}>Loading document...</div>
      ) : notFound || !doc ? (
        <div className={styles.stateBox}>
          <p>Document not found.</p>
          <Link to="/" className={styles.backLink}>
            Return to Library
          </Link>
        </div>
      ) : (
        <div className={styles.readerLayout}>
          <div className={styles.docHeader}>
            <Link to={backHref} className={styles.backBtn}>
              <ArrowLeft size={16} />
              <span>Library</span>
            </Link>
            <h1 className={styles.docTitle}>{doc.title}</h1>
            <div className={styles.docActions}>
              {doc.sourceType === 'pdf' && doc.hasOriginal ? (
                <div className={styles.modeSwitch} role="group" aria-label="View mode">
                  <button
                    type="button"
                    className={`${styles.modeBtn} ${viewMode === 'reader' ? styles.modeBtnActive : ''}`}
                    onClick={() => setViewMode('reader')}
                    aria-pressed={viewMode === 'reader'}
                  >
                    Reader
                  </button>
                  <button
                    type="button"
                    className={`${styles.modeBtn} ${viewMode === 'original' ? styles.modeBtnActive : ''}`}
                    onClick={() => setViewMode('original')}
                    aria-pressed={viewMode === 'original'}
                  >
                    Original
                  </button>
                </div>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadMarkdown(
                    sections.map((s) => s.markdown),
                    doc.title,
                  )
                }
              >
                <Download size={14} />
                <span>.md</span>
              </Button>
              {doc.hasOriginal && doc.sourceType !== 'md' ? (
                <Button variant="secondary" size="sm" onClick={() => void handleDownloadOriginal()}>
                  <Download size={14} />
                  <span>Original</span>
                </Button>
              ) : null}
            </div>
          </div>

          {downloadError ? (
            <p className={styles.downloadError} role="alert">
              {downloadError}
            </p>
          ) : null}

          {viewMode === 'original' && doc.sourceType === 'pdf' ? (
            <OriginalPdfViewer doc={doc} />
          ) : (
            <div className={styles.contentWrap}>
              {tocOpen && sections.length > 1 ? (
                <aside className={styles.tocDrawer} aria-label="Table of contents">
                  <div className={styles.tocHeader}>
                    <span>Contents</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => setTocOpen(false)}
                      aria-label="Close contents"
                    >
                      <X size={16} />
                    </Button>
                  </div>
                  <ol className={styles.tocList}>
                    {doc.sections.map((meta) => (
                      <li key={meta.id}>
                        <button
                          type="button"
                          className={`${styles.tocItem} ${meta.id === activeSection?.id ? styles.tocItemActive : ''}`}
                          onClick={() => selectSection(meta.id)}
                        >
                          {meta.title}
                        </button>
                      </li>
                    ))}
                  </ol>
                </aside>
              ) : null}

              <div className={styles.surface}>
                <div
                  ref={surfaceRef}
                  onMouseOver={handleSurfaceMouseOver}
                  onMouseOut={handleSurfaceMouseOut}
                  onClick={handleSurfaceClick}
                  onKeyDown={handleSurfaceKeyDown}
                >
                  {activeSection ? (
                    <MarkdownSection
                      sectionId={activeSection.id}
                      markdown={activeSection.markdown}
                      rehypePlugins={rehypePlugins}
                    />
                  ) : null}
                </div>

                {sections.length > 1 ? (
                  <nav className={styles.sectionNav} aria-label="Section navigation">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={activeIndex <= 0}
                      onClick={() => {
                        const prev = sections[activeIndex - 1];
                        if (prev) selectSection(prev.id);
                      }}
                    >
                      <ChevronLeft size={16} />
                      <span>Previous</span>
                    </Button>
                    <span className={styles.sectionCounter}>
                      {activeIndex + 1} / {sections.length}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={activeIndex >= sections.length - 1}
                      onClick={() => {
                        const next = sections[activeIndex + 1];
                        if (next) selectSection(next.id);
                      }}
                    >
                      <span>Next</span>
                      <ChevronRight size={16} />
                    </Button>
                  </nav>
                ) : null}
              </div>

              <AnnotationsPanel
                open={panelOpen}
                annotations={annotations}
                sections={doc.sections}
                onClose={() => setPanelOpen(false)}
                onJump={handleJumpToAnnotation}
                onDelete={handleDeleteAnnotation}
              />

              <SelectionToolbar
                selection={selection}
                isTouch={isTouch}
                onSave={handleSaveNewAnnotation}
                onDismiss={clearSelection}
              />

              <HighlightPopover
                annotation={activeAnnotation}
                anchorEl={activeMarkEl}
                isTouch={isTouch}
                pinned={pinnedPopover}
                onPin={() => setPinnedPopover(true)}
                onMouseEnter={clearHoverTimer}
                onMouseLeave={scheduleHoverClose}
                onClose={() => {
                  setActiveAnnotationId(null);
                  setActiveMarkEl(null);
                  setPinnedPopover(false);
                }}
                onUpdate={handleUpdateAnnotation}
                onDelete={handleDeleteAnnotation}
              />
            </div>
          )}
        </div>
      )}
    </Layout>
  );
}
