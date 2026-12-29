import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ChevronRight,
  FilePlus2,
  FileText,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { Layout } from '@/app/Layout';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ImportQueueBar } from '@/features/import/ImportQueueBar';
import {
  collectFromDataTransfer,
  collectFromFileList,
  importEntries,
  pickDirectoryFiles,
  supportsDirectoryPicker,
  type ImportStatus,
  type IntakeFileEntry,
} from '@/features/import/fileIntake';
import { useSettings } from '@/features/settings/SettingsContext';
import {
  createDocWithContent,
  createFolder,
  deleteDoc,
  deleteFolder,
  moveDoc,
  moveFolder,
  renameDoc,
  renameFolder,
} from '@/lib/db/repositories';
import type { Doc, Folder } from '@/lib/db/types';
import { ItemMenu } from './ItemMenu';
import { MoveItemDialog } from './MoveItemDialog';
import { useLibraryData } from './useLibraryData';
import styles from './LibraryPage.module.css';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

type ModalTarget =
  | { type: 'new-folder' }
  | { type: 'new-doc' }
  | { type: 'rename'; kind: 'folder' | 'doc'; id: string; currentName: string }
  | { type: 'move'; kind: 'folder' | 'doc'; id: string; name: string; parentId: string | null }
  | { type: 'delete'; kind: 'folder' | 'doc'; id: string; name: string };

interface LibraryPageProps {
  onOpenGlobalSearch?: () => void;
}

export function LibraryPage({ onOpenGlobalSearch }: LibraryPageProps) {
  const { folderId } = useParams<{ folderId?: string }>();
  const currentFolderId = folderId ?? null;
  const navigate = useNavigate();
  const { settings, setLibraryView } = useSettings();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dirInputRef = useRef<HTMLInputElement>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [modal, setModal] = useState<ModalTarget | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [fileDropActive, setFileDropActive] = useState(false);
  const [importStatus, setImportStatus] = useState<ImportStatus | null>(null);

  const { folders, docs, allFolders, breadcrumbs, loading, error, refresh } = useLibraryData(
    currentFolderId,
    searchQuery,
  );

  const runImport = async (entries: IntakeFileEntry[]) => {
    if (entries.length === 0) {
      setActionError('No supported files (.md, .pdf, .docx, .epub) found.');
      return;
    }
    setActionError(null);
    await importEntries(entries, currentFolderId, setImportStatus);
    await refresh();
  };

  const handleFileInputChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const entries = collectFromFileList(files);
    e.target.value = '';
    await runImport(entries);
  };

  const handleImportFolderClick = async () => {
    if (supportsDirectoryPicker()) {
      try {
        const entries = await pickDirectoryFiles();
        if (entries.length > 0) {
          await runImport(entries);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setActionError(err instanceof Error ? err.message : 'Folder import failed');
      }
    } else {
      dirInputRef.current?.click();
    }
  };

  const handlePageDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      setFileDropActive(true);
    }
  };

  const handlePageDragLeave = (e: DragEvent) => {
    if (e.currentTarget === e.target) {
      setFileDropActive(false);
    }
  };

  const handlePageDrop = async (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setFileDropActive(false);
    const entries = await collectFromDataTransfer(e.dataTransfer);
    await runImport(entries);
  };

  const openNewFolder = () => {
    setActionError(null);
    setNameInput('');
    setModal({ type: 'new-folder' });
  };

  const openNewDoc = () => {
    setActionError(null);
    setNameInput('');
    setModal({ type: 'new-doc' });
  };

  const openRename = (kind: 'folder' | 'doc', id: string, currentName: string) => {
    setActionError(null);
    setNameInput(currentName);
    setModal({ type: 'rename', kind, id, currentName });
  };

  const handleNameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setActionError('Name cannot be empty.');
      return;
    }
    try {
      if (modal.type === 'new-folder') {
        await createFolder(trimmed, currentFolderId);
      } else if (modal.type === 'new-doc') {
        const doc = await createDocWithContent({
          folderId: currentFolderId,
          title: trimmed,
          sourceType: 'md',
          originalName: `${trimmed}.md`,
          originalSize: 0,
          sections: [{ title: trimmed, markdown: `# ${trimmed}\n\n` }],
        });
        setModal(null);
        await refresh();
        navigate(`/doc/${doc.id}/edit`);
        return;
      } else if (modal.type === 'rename') {
        if (modal.kind === 'folder') {
          await renameFolder(modal.id, trimmed);
        } else {
          await renameDoc(modal.id, trimmed);
        }
      }
      setModal(null);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Operation failed');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!modal || modal.type !== 'delete') return;
    try {
      if (modal.kind === 'folder') {
        await deleteFolder(modal.id);
      } else {
        await deleteDoc(modal.id);
      }
      setModal(null);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleDragStart = (e: DragEvent, kind: 'folder' | 'doc', id: string) => {
    e.dataTransfer.setData('application/x-docshelf-item', JSON.stringify({ kind, id }));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnFolder = async (e: DragEvent, targetFolderId: string | null) => {
    const raw = e.dataTransfer.getData('application/x-docshelf-item');
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    try {
      const parsed = JSON.parse(raw) as { kind: 'folder' | 'doc'; id: string };
      if (parsed.kind === 'folder') {
        if (parsed.id === targetFolderId) return;
        await moveFolder(parsed.id, targetFolderId);
      } else {
        await moveDoc(parsed.id, targetFolderId);
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not move item');
    }
  };

  const renderFolderCard = (folder: Folder) => (
    <div
      key={folder.id}
      className={`${styles.card} ${dragOverFolderId === folder.id ? styles.dropTarget : ''}`}
      draggable
      onDragStart={(e) => handleDragStart(e, 'folder', folder.id)}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-docshelf-item')) {
          e.preventDefault();
          setDragOverFolderId(folder.id);
        }
      }}
      onDragLeave={() => setDragOverFolderId(null)}
      onDrop={(e) => void handleDropOnFolder(e, folder.id)}
      onClick={() => navigate(`/folder/${folder.id}`)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(`/folder/${folder.id}`);
        }
      }}
    >
      <div className={styles.itemMain}>
        <FolderIcon size={20} className={styles.folderIcon} />
        <div className={styles.itemInfo}>
          <span className={styles.itemTitle}>{folder.name}</span>
          <span className={styles.itemMeta}>Folder · {formatDate(folder.updatedAt)}</span>
        </div>
      </div>
      <ItemMenu
        label={folder.name}
        onRename={() => openRename('folder', folder.id, folder.name)}
        onMove={() =>
          setModal({
            type: 'move',
            kind: 'folder',
            id: folder.id,
            name: folder.name,
            parentId: folder.parentId,
          })
        }
        onDelete={() =>
          setModal({ type: 'delete', kind: 'folder', id: folder.id, name: folder.name })
        }
      />
    </div>
  );

  const renderDocCard = (doc: Doc) => (
    <div
      key={doc.id}
      className={styles.card}
      draggable
      onDragStart={(e) => handleDragStart(e, 'doc', doc.id)}
      onClick={() => navigate(`/doc/${doc.id}`)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          navigate(`/doc/${doc.id}`);
        }
      }}
    >
      <div className={styles.itemMain}>
        <FileText size={20} className={styles.docIcon} />
        <div className={styles.itemInfo}>
          <span className={styles.itemTitle}>{doc.title}</span>
          <span className={styles.itemMeta}>
            <span className={styles.badge}>{doc.sourceType.toUpperCase()}</span>
            {doc.originalSize > 0 ? ` · ${formatBytes(doc.originalSize)}` : ''}
            {` · ${formatDate(doc.updatedAt)}`}
          </span>
        </div>
      </div>
      <ItemMenu
        label={doc.title}
        onEdit={() => navigate(`/doc/${doc.id}/edit`)}
        onRename={() => openRename('doc', doc.id, doc.title)}
        onMove={() =>
          setModal({
            type: 'move',
            kind: 'doc',
            id: doc.id,
            name: doc.title,
            parentId: doc.folderId,
          })
        }
        onDelete={() => setModal({ type: 'delete', kind: 'doc', id: doc.id, name: doc.title })}
      />
    </div>
  );

  return (
    <Layout onOpenSearch={onOpenGlobalSearch}>
      <div
        className={`${styles.dropZone} ${fileDropActive ? styles.dropZoneActive : ''}`}
        onDragOver={handlePageDragOver}
        onDragLeave={handlePageDragLeave}
        onDrop={(e) => void handlePageDrop(e)}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.pdf,.docx,.epub"
          multiple
          hidden
          onChange={(e) => void handleFileInputChange(e)}
        />
        <input
          ref={dirInputRef}
          type="file"
          multiple
          hidden
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={(e) => void handleFileInputChange(e)}
        />

        <div className={styles.toolbar}>
          <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
            <Link
              to="/"
              className={`${styles.crumb} ${!currentFolderId ? styles.crumbCurrent : ''}`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-docshelf-item')) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => void handleDropOnFolder(e, null)}
            >
              Library
            </Link>
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.id} className={styles.crumbPart}>
                <ChevronRight size={15} className={styles.crumbSep} />
                <Link
                  to={`/folder/${crumb.id}`}
                  className={`${styles.crumb} ${idx === breadcrumbs.length - 1 ? styles.crumbCurrent : ''}`}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('application/x-docshelf-item')) {
                      e.preventDefault();
                    }
                  }}
                  onDrop={(e) => void handleDropOnFolder(e, crumb.id)}
                >
                  {crumb.name}
                </Link>
              </span>
            ))}
          </nav>

          <div className={styles.controls}>
            <div className={styles.searchBox}>
              <Search size={16} className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                placeholder="Search library..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search library by name"
              />
              {searchQuery ? (
                <button
                  type="button"
                  className={styles.clearBtn}
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              ) : null}
            </div>

            <div className={styles.viewToggle} role="group" aria-label="Layout view">
              <Button
                variant={settings.libraryView === 'grid' ? 'secondary' : 'ghost'}
                size="sm"
                iconOnly
                onClick={() => setLibraryView('grid')}
                aria-label="Grid view"
                aria-pressed={settings.libraryView === 'grid'}
              >
                <LayoutGrid size={16} />
              </Button>
              <Button
                variant={settings.libraryView === 'list' ? 'secondary' : 'ghost'}
                size="sm"
                iconOnly
                onClick={() => setLibraryView('list')}
                aria-label="List view"
                aria-pressed={settings.libraryView === 'list'}
              >
                <List size={16} />
              </Button>
            </div>

            <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload size={16} />
              <span>Import Files</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleImportFolderClick()}>
              <FolderOpen size={16} />
              <span>Import Folder</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openNewFolder}>
              <FolderPlus size={16} />
              <span>New Folder</span>
            </Button>
            <Button variant="primary" size="sm" onClick={openNewDoc}>
              <FilePlus2 size={16} />
              <span>New Doc</span>
            </Button>
          </div>
        </div>

        <ImportQueueBar status={importStatus} onDismiss={() => setImportStatus(null)} />

        {error || actionError ? (
          <div className={styles.bannerError} role="alert">
            {error ?? actionError}
          </div>
        ) : null}

        {loading ? (
          <div className={styles.empty}>Loading library...</div>
        ) : folders.length === 0 && docs.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>
              {searchQuery.trim() ? 'No matching items found' : 'This folder is empty'}
            </p>
            <p className={styles.emptySub}>
              {searchQuery.trim()
                ? 'Try a different keyword.'
                : 'Drag and drop PDF, MD, DOCX, or EPUB files here, or use the buttons above.'}
            </p>
          </div>
        ) : (
          <div className={settings.libraryView === 'grid' ? styles.grid : styles.list}>
            {folders.map(renderFolderCard)}
            {docs.map(renderDocCard)}
          </div>
        )}
      </div>

      <Dialog
        open={modal?.type === 'new-folder' || modal?.type === 'new-doc' || modal?.type === 'rename'}
        title={
          modal?.type === 'new-folder'
            ? 'New Folder'
            : modal?.type === 'new-doc'
              ? 'New Markdown Document'
              : 'Rename'
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" form="library-name-form">
              {modal?.type === 'rename' ? 'Save' : 'Create'}
            </Button>
          </>
        }
      >
        <form id="library-name-form" onSubmit={(e) => void handleNameSubmit(e)}>
          <label className={styles.fieldLabel}>
            <span>Name</span>
            <input
              type="text"
              className={styles.textInput}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              autoFocus
              maxLength={200}
            />
          </label>
          {actionError ? <p className={styles.inlineError}>{actionError}</p> : null}
        </form>
      </Dialog>

      {modal?.type === 'move' ? (
        <MoveItemDialog
          open
          itemName={modal.name}
          itemKind={modal.kind}
          itemId={modal.id}
          currentParentId={modal.parentId}
          allFolders={allFolders}
          onClose={() => setModal(null)}
          onConfirm={async (targetId) => {
            if (modal.kind === 'folder') {
              await moveFolder(modal.id, targetId);
            } else {
              await moveDoc(modal.id, targetId);
            }
            await refresh();
          }}
        />
      ) : null}

      <Dialog
        open={modal?.type === 'delete'}
        title={`Delete ${modal?.type === 'delete' ? modal.kind : ''}`}
        onClose={() => setModal(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void handleDeleteConfirm()}>
              Delete
            </Button>
          </>
        }
      >
        <p className={styles.confirmText}>
          Are you sure you want to delete{' '}
          <strong>{modal?.type === 'delete' ? modal.name : ''}</strong>?
          {modal?.type === 'delete' && modal.kind === 'folder'
            ? ' All nested folders and documents inside it will also be deleted.'
            : ' Its annotations will also be removed.'}
        </p>
      </Dialog>
    </Layout>
  );
}
