import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileEdit,
  ListTree,
  X,
} from 'lucide-react';
import { Layout } from '@/app/Layout';
import { Button } from '@/components/ui/Button';
import {
  getDoc,
  getDocSections,
  getOriginalBlob,
  getProgress,
  saveProgress,
} from '@/lib/db/repositories';
import type { Doc, Section } from '@/lib/db/types';
import { MarkdownSection } from './MarkdownSection';
import { OriginalPdfViewer } from './OriginalPdfViewer';
import { useDocAssets } from './useDocAssets';
import styles from './ReaderPage.module.css';

interface ReaderPageProps {
  onOpenGlobalSearch?: () => void;
}

export function ReaderPage({ onOpenGlobalSearch }: ReaderPageProps) {
  const { docId } = useParams<{ docId: string }>();
  const navigate = useNavigate();

  const [doc, setDoc] = useState<Doc | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'reader' | 'original'>('reader');
  const [tocOpen, setTocOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const assetUrls = useDocAssets(docId);
  const restoredOffsetRef = useRef<number | null>(null);

  useEffect(() => {
    if (!docId) return;
    let active = true;
    setLoading(true);
    setNotFound(false);

    void Promise.all([getDoc(docId), getDocSections(docId), getProgress(docId)]).then(
      ([loadedDoc, loadedSections, prog]) => {
        if (!active) return;
        if (!loadedDoc) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        setDoc(loadedDoc);
        setSections(loadedSections);

        const initialSection =
          prog && loadedSections.some((s) => s.id === prog.sectionId)
            ? prog.sectionId
            : (loadedSections[0]?.id ?? null);
        setActiveSectionId(initialSection);
        restoredOffsetRef.current = prog?.offset ?? null;
        setLoading(false);
      },
    );

    return () => {
      active = false;
    };
  }, [docId]);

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

  const selectSection = useCallback(
    (sectionId: string) => {
      setActiveSectionId(sectionId);
      setTocOpen(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (docId) {
        void saveProgress(docId, sectionId, 0);
      }
    },
    [docId],
  );

  const handleDownloadOriginal = async () => {
    if (!doc) return;
    const stored = await getOriginalBlob(doc);
    if (!stored) return;
    const url = URL.createObjectURL(stored.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.originalName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadMarkdown = () => {
    if (!doc || sections.length === 0) return;
    const full = sections.map((s) => s.markdown).join('\n\n---\n\n');
    const blob = new Blob([full], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const backHref = doc?.folderId ? `/folder/${doc.folderId}` : '/';

  const headerActions = doc ? (
    <>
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
    <Layout headerActions={headerActions} onOpenSearch={onOpenGlobalSearch}>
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
              <Button variant="secondary" size="sm" onClick={handleDownloadMarkdown}>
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
                {activeSection ? (
                  <MarkdownSection
                    sectionId={activeSection.id}
                    markdown={activeSection.markdown}
                    assetUrls={assetUrls}
                  />
                ) : null}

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
            </div>
          )}
        </div>
      )}
    </Layout>
  );
}
