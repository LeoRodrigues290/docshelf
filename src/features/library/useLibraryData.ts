import { useCallback, useEffect, useRef, useState } from 'react';
import { useSync } from '@/features/sync/SyncContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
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

const SEARCH_DELAY_MS = 120;

async function searchLibrary(query: string): Promise<[Folder[], Doc[]]> {
  const [folders, docs] = await Promise.all([listAllFolders(), listAllDocs()]);
  return [
    folders.filter((f) => f.name.toLowerCase().includes(query)),
    docs.filter(
      (d) => d.title.toLowerCase().includes(query) || d.originalName.toLowerCase().includes(query),
    ),
  ];
}

export function useLibraryData(folderId: string | null, searchQuery: string): LibraryState {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [allFolders, setAllFolders] = useState<Folder[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<Folder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latestLoad = useRef(0);

  const { revision } = useSync();
  const query = useDebouncedValue(searchQuery.trim().toLowerCase(), SEARCH_DELAY_MS);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    try {
      const [everyFolder, path, [visibleFolders, visibleDocs]] = await Promise.all([
        listAllFolders(),
        getFolderPath(folderId),
        query ? searchLibrary(query) : Promise.all([listFolders(folderId), listDocs(folderId)]),
      ]);
      if (loadId !== latestLoad.current) return;
      setAllFolders(everyFolder);
      setBreadcrumbs(path);
      setFolders(visibleFolders);
      setDocs(visibleDocs);
      setError(null);
    } catch (err) {
      if (loadId !== latestLoad.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load library');
    }
    setLoading(false);
  }, [folderId, query]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  return { folders, docs, allFolders, breadcrumbs, loading, error, refresh: load };
}
