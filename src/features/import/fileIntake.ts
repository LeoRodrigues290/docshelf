import { convertFile } from '@/lib/convert';
import { detectSourceType } from '@/lib/convert/types';
import { createId } from '@/lib/db/id';
import { createDocWithContent, createFolder, listAllFolders } from '@/lib/db/repositories';
import type { Folder } from '@/lib/db/types';

export interface IntakeFileEntry {
  file: File;
  relativeDirs: string[];
}

export interface ImportStatus {
  total: number;
  completed: number;
  currentFile: string;
  stage: string;
  fraction: number;
  errors: string[];
  warnings: string[];
  done: boolean;
}

interface DirHandleLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirHandleLike | FileHandleLike>;
}

interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirHandleLike>;
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
  );
}

export async function pickDirectoryFiles(): Promise<IntakeFileEntry[]> {
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) return [];
  const rootHandle = await picker({ mode: 'read' });
  const entries: IntakeFileEntry[] = [];

  async function walk(handle: DirHandleLike, prefix: string[]) {
    for await (const child of handle.values()) {
      if (child.kind === 'directory') {
        await walk(child, [...prefix, child.name]);
      } else if (detectSourceType(child.name)) {
        const file = await child.getFile();
        entries.push({ file, relativeDirs: prefix });
      }
    }
  }

  await walk(rootHandle, [rootHandle.name]);
  return entries;
}

export function collectFromFileList(files: FileList | File[]): IntakeFileEntry[] {
  const result: IntakeFileEntry[] = [];
  for (const file of Array.from(files)) {
    if (!detectSourceType(file.name)) continue;
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const parts = relPath ? relPath.split('/').filter(Boolean) : [];
    const relativeDirs = parts.length > 1 ? parts.slice(0, -1) : [];
    result.push({ file, relativeDirs });
  }
  return result;
}

interface WebkitEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: WebkitEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

function readAllDirectoryEntries(entry: WebkitEntryLike): Promise<WebkitEntryLike[]> {
  return new Promise((resolve, reject) => {
    const reader = entry.createReader?.();
    if (!reader) {
      resolve([]);
      return;
    }
    const collected: WebkitEntryLike[] = [];
    const readNext = () => {
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          resolve(collected);
        } else {
          collected.push(...batch);
          readNext();
        }
      }, reject);
    };
    readNext();
  });
}

export async function collectFromDataTransfer(dt: DataTransfer): Promise<IntakeFileEntry[]> {
  const items = Array.from(dt.items ?? []);
  const webkitEntries = items
    .map((item) => item.webkitGetAsEntry?.() as unknown as WebkitEntryLike | null | undefined)
    .filter((entry): entry is WebkitEntryLike => Boolean(entry));

  if (webkitEntries.length === 0) {
    return collectFromFileList(dt.files);
  }

  const results: IntakeFileEntry[] = [];

  async function walk(entry: WebkitEntryLike, dirs: string[]) {
    if (entry.isFile && entry.file) {
      if (!detectSourceType(entry.name)) return;
      const file = await new Promise<File>((resolve, reject) => {
        entry.file!(resolve, reject);
      });
      results.push({ file, relativeDirs: dirs });
    } else if (entry.isDirectory) {
      const children = await readAllDirectoryEntries(entry);
      for (const child of children) {
        await walk(child, [...dirs, entry.name]);
      }
    }
  }

  for (const entry of webkitEntries) {
    await walk(entry, []);
  }
  return results;
}

export async function importEntries(
  entries: IntakeFileEntry[],
  baseFolderId: string | null,
  onStatus: (status: ImportStatus) => void,
): Promise<ImportStatus> {
  const status: ImportStatus = {
    total: entries.length,
    completed: 0,
    currentFile: '',
    stage: '',
    fraction: 0,
    errors: [],
    warnings: [],
    done: false,
  };

  if (entries.length === 0) {
    status.done = true;
    onStatus({ ...status });
    return status;
  }

  const existingFolders = await listAllFolders();
  const folderCache = new Map<string, Folder>();
  for (const f of existingFolders) {
    folderCache.set(`${f.parentId ?? '__root__'}::${f.name.toLowerCase()}`, f);
  }

  async function ensureFolderPath(dirs: string[]): Promise<string | null> {
    let parentId = baseFolderId;
    for (const dirName of dirs) {
      const key = `${parentId ?? '__root__'}::${dirName.toLowerCase()}`;
      let folder = folderCache.get(key);
      if (!folder) {
        folder = await createFolder(dirName, parentId);
        folderCache.set(key, folder);
      }
      parentId = folder.id;
    }
    return parentId;
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    status.currentFile = entry.file.name;
    status.stage = 'Starting';
    status.fraction = i / entries.length;
    onStatus({ ...status });

    try {
      const targetFolderId = await ensureFolderPath(entry.relativeDirs);
      const docId = createId();
      const converted = await convertFile(entry.file, docId, (partFraction, stage) => {
        status.stage = stage;
        status.fraction = (i + partFraction) / entries.length;
        onStatus({ ...status });
      });

      await createDocWithContent({
        id: docId,
        folderId: targetFolderId,
        title: converted.title,
        sourceType: converted.sourceType,
        originalName: entry.file.name,
        originalSize: entry.file.size,
        sections: converted.sections,
        originalBlob: {
          blob: entry.file,
          mimeType: entry.file.type || 'application/octet-stream',
        },
        assets: converted.assets,
      });

      for (const w of converted.warnings) {
        status.warnings.push(`${entry.file.name}: ${w}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Conversion failed';
      status.errors.push(`${entry.file.name}: ${message}`);
    }

    status.completed = i + 1;
    status.fraction = status.completed / entries.length;
    onStatus({ ...status });
  }

  status.done = true;
  status.stage = 'Completed';
  onStatus({ ...status });
  return status;
}
