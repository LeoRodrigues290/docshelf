import { useCallback, useEffect, useState } from 'react';
import {
  getFolderPath,
  listAllDocs,
  listAllFolders,
  listDocs,
  listFolders,
} from '@/lib/db/repositories';
import type { Doc, Folder } from '@/lib/db/types';

export interface LibraryState {
  folders: Folder[];
  docs: Doc[];
  allFolders: Folder[];
  breadcrumbs: Folder[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useLibraryData(folderId: string | null, searchQuery: string): LibraryState {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [allFolders, setAllFolders] = useState<Folder[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const trimmed = searchQuery.trim().toLowerCase();
      const [everyFolder, path] = await Promise.all([listAllFolders(), getFolderPath(folderId)]);
      setAllFolders(everyFolder);
      setBreadcrumbs(path);

      if (trimmed) {
        const everyDoc = await listAllDocs();
        setFolders(everyFolder.filter((f) => f.name.toLowerCase().includes(trimmed)));
        setDocs(
          everyDoc.filter(
            (d) =>
              d.title.toLowerCase().includes(trimmed) ||
              d.originalName.toLowerCase().includes(trimmed),
          ),
        );
      } else {
        const [childFolders, childDocs] = await Promise.all([
          listFolders(folderId),
          listDocs(folderId),
        ]);
        setFolders(childFolders);
        setDocs(childDocs);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load library');
    } finally {
      setLoading(false);
    }
  }, [folderId, searchQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  return { folders, docs, allFolders, breadcrumbs, loading, error, refresh: load };
}
