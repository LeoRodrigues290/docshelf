import { useDeferredValue, useEffect, useState } from 'react';
import { Link, useBlocker, useParams } from 'react-router';
import { ArrowLeft, Check, CircleAlert, Download, Eye, Pencil, Save } from 'lucide-react';
import { Layout } from '@/app/Layout';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { MarkdownSection } from '@/features/reader/MarkdownSection';
import { useSync } from '@/features/sync/SyncContext';
import { reanchorSectionAnnotations } from '@/lib/anchoring/anchor';
import { markdownToRenderedText } from '@/lib/anchoring/renderedText';
import {
  bulkUpdateAnnotations,
  getDoc,
  getDocSections,
  listAnnotationsByDoc,
  saveSectionMarkdown,
} from '@/lib/db/repositories';
import type { Annotation, Doc, Section } from '@/lib/db/types';
import { downloadMarkdown } from '@/lib/download';
import { CodeMirrorEditor } from './CodeMirrorEditor';
import styles from './EditorPage.module.css';

interface EditorStatus {
  message: string;
  isError: boolean;
}

function describeSave(annotations: Annotation[]): string {
  if (annotations.length === 0) return 'Saved.';
  const detached = annotations.filter((a) => a.status === 'orphaned').length;
  const anchored = `${annotations.length - detached} annotation(s) anchored`;
  return detached > 0 ? `Saved. ${anchored}, ${detached} detached.` : `Saved. ${anchored}.`;
}

export default function EditorPage() {
  const { docId } = useParams<{ docId: string }>();
  const { revision } = useSync();

  const [doc, setDoc] = useState<Doc | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  // Null while the section has no unsaved edits, so changes synced from elsewhere show up.
  const [draft, setDraft] = useState<string | null>(null);
  const [requestedSectionId, setRequestedSectionId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'edit' | 'preview'>('edit');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<EditorStatus | null>(null);

  useEffect(() => {
    if (!docId) return;
    let active = true;
    void Promise.all([getDoc(docId), getDocSections(docId), listAnnotationsByDoc(docId)]).then(
      ([loadedDoc, loadedSections, loadedAnnotations]) => {
        if (!active) return;
        setDoc(loadedDoc ?? null);
        setSections(loadedSections);
        setAnnotations(loadedAnnotations);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [docId, revision]);

  const activeSection = sections.find((s) => s.id === activeSectionId) ?? sections[0] ?? null;
  const content = draft ?? activeSection?.markdown ?? '';
  const previewContent = useDeferredValue(content);
  const isDirty = draft !== null;

  const blocker = useBlocker(isDirty);
  const isConfirmingLeave = blocker.state === 'blocked' || requestedSectionId !== null;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleChange = (next: string) => {
    setDraft(next === activeSection?.markdown ? null : next);
    setStatus(null);
  };

  const openSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    setDraft(null);
    setStatus(null);
  };

  const handleSelectSection = (sectionId: string) => {
    if (isDirty) setRequestedSectionId(sectionId);
    else openSection(sectionId);
  };

  const handleSave = async (): Promise<boolean> => {
    if (!docId || !activeSection || draft === null || saving) return false;
    setSaving(true);
    setStatus(null);

    try {
      const title = /^#\s+(.+)$/m.exec(draft)?.[1]?.trim();
      const saved = await saveSectionMarkdown(docId, activeSection.id, draft, title);
      setDoc(saved.doc);
      setSections((prev) => prev.map((s) => (s.id === saved.section.id ? saved.section : s)));
      // Text typed while the save was running stays as a new draft.
      setDraft((current) => (current === draft ? null : current));

      const reanchored = reanchorSectionAnnotations(
        markdownToRenderedText(draft),
        annotations.filter((a) => a.sectionId === activeSection.id),
      );
      await bulkUpdateAnnotations(reanchored);
      setAnnotations(await listAnnotationsByDoc(docId));
      setStatus({ message: describeSave(reanchored), isError: false });
      return true;
    } catch (err) {
      setStatus({ message: err instanceof Error ? err.message : 'Save failed', isError: true });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const stay = () => {
    setRequestedSectionId(null);
    blocker.reset?.();
  };

  const leave = () => {
    if (requestedSectionId) {
      openSection(requestedSectionId);
      setRequestedSectionId(null);
    } else {
      blocker.proceed?.();
    }
  };

  const saveAndLeave = async () => {
    if (await handleSave()) leave();
    else stay();
  };

  return (
    <Layout>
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
              {status ? (
                <span
                  className={`${styles.status} ${status.isError ? styles.statusError : ''}`}
                  role={status.isError ? 'alert' : 'status'}
                >
                  {status.isError ? <CircleAlert size={14} /> : <Check size={14} />}
                  <span>{status.message}</span>
                </span>
              ) : isDirty ? (
                <span className={styles.dirtyBadge}>Unsaved</span>
              ) : null}

              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadMarkdown(
                    sections.map((s) => (s.id === activeSection.id ? content : s.markdown)),
                    doc.title,
                  )
                }
              >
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
                value={content}
                onChange={handleChange}
                onSave={() => void handleSave()}
              />
            </div>

            <div
              className={`${styles.previewPane} ${mobileTab !== 'preview' ? styles.hideMobile : ''}`}
            >
              <MarkdownSection sectionId={activeSection.id} markdown={previewContent} />
            </div>
          </div>
        </div>
      )}

      <Dialog
        open={isConfirmingLeave}
        title="Unsaved changes"
        onClose={stay}
        footer={
          <>
            <Button variant="ghost" onClick={stay} disabled={saving}>
              Keep editing
            </Button>
            <Button variant="secondary" onClick={leave} disabled={saving}>
              Discard
            </Button>
            <Button variant="primary" onClick={() => void saveAndLeave()} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </Button>
          </>
        }
      >
        <p className={styles.confirmText}>
          This section has edits that were not saved. Save them before leaving?
        </p>
      </Dialog>
    </Layout>
  );
}
