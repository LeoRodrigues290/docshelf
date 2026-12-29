import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { Download, Search, Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { readFileAsText } from '@/lib/convert/types';
import { listAllAnnotations, listAllDocs } from '@/lib/db/repositories';
import type { Annotation, Doc } from '@/lib/db/types';
import { exportAnnotationsPayload, importAnnotationsPayload } from './exportImport';
import styles from './GlobalAnnotationsModal.module.css';

interface GlobalAnnotationsModalProps {
  open: boolean;
  onClose: () => void;
}

export function GlobalAnnotationsModal({ open, onClose }: GlobalAnnotationsModalProps) {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    const [allAnn, allDocs] = await Promise.all([listAllAnnotations(), listAllDocs()]);
    setAnnotations(allAnn);
    setDocs(allDocs);
  };

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    void load();
  }, [open]);

  const docMap = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return annotations.filter((a) => {
      if (!q) return true;
      const docTitle = docMap.get(a.docId)?.title.toLowerCase() ?? '';
      return (
        a.note.toLowerCase().includes(q) ||
        a.anchor.quote.toLowerCase().includes(q) ||
        docTitle.includes(q)
      );
    });
  }, [annotations, docMap, query]);

  const handleExport = async () => {
    const payload = await exportAnnotationsPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `docshelf-annotations-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported ${payload.annotations.length} annotation(s).`);
  };

  const handleImportChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const summary = await importAnnotationsPayload(text);
      setStatusMsg(
        `Imported ${summary.imported}, updated ${summary.updated}, skipped ${summary.skipped}.`,
      );
      await load();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Import failed');
    }
  };

  return (
    <Dialog
      open={open}
      title="Annotations"
      onClose={onClose}
      maxWidth={620}
      footer={
        <div className={styles.footerBar}>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => void handleImportChange(e)}
          />
          <div className={styles.footerActions}>
            <Button variant="secondary" size="sm" onClick={() => void handleExport()}>
              <Download size={15} />
              <span>Export JSON</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload size={15} />
              <span>Import JSON</span>
            </Button>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className={styles.body}>
        <div className={styles.searchWrap}>
          <Search size={16} className={styles.searchIcon} />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search across all annotations..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            aria-label="Search all annotations"
          />
        </div>

        {statusMsg ? (
          <p className={styles.status} role="status">
            {statusMsg}
          </p>
        ) : null}

        {results.length === 0 ? (
          <p className={styles.empty}>No annotations match your search.</p>
        ) : (
          <ul className={styles.list}>
            {results.map((ann) => {
              const doc = docMap.get(ann.docId);
              return (
                <li key={ann.id}>
                  <button
                    type="button"
                    className={styles.item}
                    onClick={() => {
                      onClose();
                      navigate(
                        `/doc/${ann.docId}?section=${encodeURIComponent(ann.sectionId)}&annotation=${encodeURIComponent(ann.id)}`,
                      );
                    }}
                  >
                    <div className={styles.itemMeta}>
                      <span className={styles.dot} data-color={ann.color} />
                      <span className={styles.docName}>{doc?.title ?? 'Unknown document'}</span>
                    </div>
                    <p className={styles.quote}>“{ann.anchor.quote}”</p>
                    {ann.note ? <p className={styles.note}>{ann.note}</p> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
