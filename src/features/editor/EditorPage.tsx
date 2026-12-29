import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Check, Download, Eye, Pencil, Save } from 'lucide-react';
import { Layout } from '@/app/Layout';
import { Button } from '@/components/ui/Button';
import { MarkdownSection } from '@/features/reader/MarkdownSection';
import { useDocAssets } from '@/features/reader/useDocAssets';
import { reanchorSectionAnnotations } from '@/lib/anchoring/anchor';
import { markdownToPlainText } from '@/lib/anchoring/plainText';
import {
  bulkUpdateAnnotations,
  getDoc,
  getDocSections,
  listAnnotationsByDoc,
  saveSectionMarkdown,
} from '@/lib/db/repositories';
import type { Annotation, Doc, Section } from '@/lib/db/types';
import { CodeMirrorEditor } from './CodeMirrorEditor';
import styles from './EditorPage.module.css';

interface EditorPageProps {
  onOpenGlobalSearch?: () => void;
}

export default function EditorPage({ onOpenGlobalSearch }: EditorPageProps) {
  const { docId } = useParams<{ docId: string }>();

  const [doc, setDoc] = useState<Doc | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const previewRef = useRef<HTMLDivElement>(null);
  const assetUrls = useDocAssets(docId);

  useEffect(() => {
    if (!docId) return;
    let active = true;
    setLoading(true);

    void Promise.all([getDoc(docId), getDocSections(docId), listAnnotationsByDoc(docId)]).then(
      ([loadedDoc, loadedSections, loadedAnnotations]) => {
        if (!active) return;
        setDoc(loadedDoc ?? null);
        setSections(loadedSections);
        setAnnotations(loadedAnnotations);
        const first = loadedSections[0];
        if (first) {
          setActiveSectionId(first.id);
          setDraft(first.markdown);
          setSavedContent(first.markdown);
        }
        setLoading(false);
      },
    );

    return () => {
      active = false;
    };
  }, [docId]);

  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeSectionId) ?? null,
    [sections, activeSectionId],
  );

  const isDirty = draft !== savedContent;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleSelectSection = (nextId: string) => {
    const next = sections.find((s) => s.id === nextId);
    if (!next) return;
    setActiveSectionId(next.id);
    setDraft(next.markdown);
    setSavedContent(next.markdown);
    setStatusMessage(null);
  };

  const handleSave = useCallback(async () => {
    if (!docId || !activeSection || saving) return;
    setSaving(true);
    setStatusMessage(null);

    try {
      const headingMatch = draft.match(/^#\s+(.+)$/m);
      const nextTitle = headingMatch?.[1]?.trim();

      const { doc: updatedDoc, section: updatedSection } = await saveSectionMarkdown(
        docId,
        activeSection.id,
        draft,
        nextTitle,
      );

      setDoc(updatedDoc);
      setSections((prev) => prev.map((s) => (s.id === updatedSection.id ? updatedSection : s)));
      setSavedContent(draft);

      const sectionAnns = annotations.filter((a) => a.sectionId === activeSection.id);
      if (sectionAnns.length > 0) {
        const renderedText = previewRef.current?.textContent?.trim() || markdownToPlainText(draft);
        const reanchored = reanchorSectionAnnotations(renderedText, sectionAnns);
        await bulkUpdateAnnotations(reanchored);
        const refreshed = await listAnnotationsByDoc(docId);
        setAnnotations(refreshed);

        const orphanedCount = reanchored.filter((a) => a.status === 'orphaned').length;
        const anchoredCount = reanchored.length - orphanedCount;
        setStatusMessage(
          orphanedCount > 0
            ? `Saved. ${anchoredCount} annotation(s) anchored, ${orphanedCount} detached.`
            : `Saved. ${anchoredCount} annotation(s) anchored.`,
        );
      } else {
        setStatusMessage('Saved.');
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }, [docId, activeSection, saving, draft, annotations]);

  const handleDownloadMarkdown = () => {
    if (!doc || sections.length === 0) return;
    const merged = sections
      .map((s) => (s.id === activeSectionId ? draft : s.markdown))
      .join('\n\n---\n\n');
    const blob = new Blob([merged], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Layout onOpenSearch={onOpenGlobalSearch}>
      {loading ? (
        <div className={styles.stateBox}>Loading editor...</div>
      ) : !doc || !activeSection ? (
        <div className={styles.stateBox}>
          <p>Document not found.</p>
          <Link to="/" className={styles.link}>
            Return to Library
          </Link>
        </div>
      ) : (
        <div className={styles.wrapper}>
          <div className={styles.bar}>
            <div className={styles.barLeft}>
              <Link to={`/doc/${doc.id}`} className={styles.backBtn}>
                <ArrowLeft size={16} />
                <span>Reader</span>
              </Link>
              <h1 className={styles.title}>{doc.title}</h1>
              {sections.length > 1 ? (
                <select
                  className={styles.sectionSelect}
                  value={activeSection.id}
                  onChange={(e) => handleSelectSection(e.target.value)}
                  aria-label="Select section to edit"
                >
                  {doc.sections.map((meta, idx) => (
                    <option key={meta.id} value={meta.id}>
                      {idx + 1}. {meta.title}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            <div className={styles.barRight}>
              {statusMessage ? (
                <span className={styles.status} role="status">
                  <Check size={14} />
                  <span>{statusMessage}</span>
                </span>
              ) : isDirty ? (
                <span className={styles.dirtyBadge}>Unsaved</span>
              ) : null}

              <Button variant="secondary" size="sm" onClick={handleDownloadMarkdown}>
                <Download size={14} />
                <span>.md</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleSave()}
                disabled={saving || !isDirty}
              >
                <Save size={15} />
                <span>{saving ? 'Saving...' : 'Save'}</span>
              </Button>
            </div>
          </div>

          <div className={styles.mobileTabs} role="tablist" aria-label="Editor view">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'edit'}
              className={`${styles.tabBtn} ${mobileTab === 'edit' ? styles.tabActive : ''}`}
              onClick={() => setMobileTab('edit')}
            >
              <Pencil size={15} />
              <span>Edit</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'preview'}
              className={`${styles.tabBtn} ${mobileTab === 'preview' ? styles.tabActive : ''}`}
              onClick={() => setMobileTab('preview')}
            >
              <Eye size={15} />
              <span>Preview</span>
            </button>
          </div>

          <div className={styles.panes}>
            <div
              className={`${styles.editorPane} ${mobileTab !== 'edit' ? styles.hideMobile : ''}`}
            >
              <CodeMirrorEditor
                key={activeSection.id}
                value={draft}
                onChange={setDraft}
                onSave={() => void handleSave()}
              />
            </div>

            <div
              ref={previewRef}
              className={`${styles.previewPane} ${mobileTab !== 'preview' ? styles.hideMobile : ''}`}
            >
              <MarkdownSection
                sectionId={activeSection.id}
                markdown={draft}
                assetUrls={assetUrls}
              />
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
