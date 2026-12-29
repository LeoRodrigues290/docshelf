import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createFolder, listAllFolders, listOutbox } from '@/lib/db/repositories';
import { resetDBForTests } from '@/lib/db/schema';
import { runSync } from './syncClient';

describe('syncClient', () => {
  beforeEach(async () => {
    await resetDBForTests();
  });

  it('pushes outbox changes, clears outbox, and merges newer remote records via LWW', async () => {
    const localFolder = await createFolder('Local Notes');
    expect(await listOutbox()).toHaveLength(1);

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/sync' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { folders: Array<{ id: string }> };
        expect(body.folders.map((f) => f.id)).toContain(localFolder.id);
        return new Response(JSON.stringify({ ok: true, serverTime: 2000 }), { status: 200 });
      }
      if (url.startsWith('/api/sync?since=')) {
        return new Response(
          JSON.stringify({
            serverTime: 2000,
            folders: [
              // Stale remote version should NOT overwrite newer local record.
              { ...localFolder, name: 'Stale Name', updatedAt: localFolder.updatedAt - 1000 },
              // New remote folder should be added.
              {
                id: 'remote-folder-1',
                parentId: null,
                name: 'Synced Folder',
                createdAt: 1500,
                updatedAt: 1900,
              },
            ],
            docs: [],
            sections: [],
            annotations: [],
            progress: [],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const result = await runSync(mockFetch as unknown as typeof fetch);
    expect(result.pushed).toBe(1);
    expect(result.pulled).toBe(1);
    expect(await listOutbox()).toHaveLength(0);

    const folders = await listAllFolders();
    expect(folders.map((f) => f.name)).toEqual(['Local Notes', 'Synced Folder']);
  });
});
