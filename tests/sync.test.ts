// @vitest-environment node
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAnnotation,
  createDocWithContent,
  createFolder,
  deleteDoc,
  deleteFolder,
  getBlob,
  getDoc,
  getDocSections,
  listAllFolders,
  listAnnotationsByDoc,
  listDocs,
  listFolders,
  listOutbox,
  moveDoc,
  renameFolder,
  saveProgress,
  saveSectionMarkdown,
  updateAnnotation,
} from '@/lib/db/repositories';
import { closeDB, getDB } from '@/lib/db/schema';
import { resolveBlob } from '@/lib/sync/blobs';
import { runSync } from '@/lib/sync/syncClient';
import { createFakeD1, createFakeR2, createFakeServer, ORIGIN } from './support/fakeCloudflare';

type RequestHook = (request: Request) => Promise<Response | void> | Response | void;

let d1: ReturnType<typeof createFakeD1>;
let r2: ReturnType<typeof createFakeR2>;
let server: ReturnType<typeof createFakeServer>;
let requests: string[];
let onRequest: RequestHook;

const laptop = { factory: new IDBFactory() };
const phone = { factory: new IDBFactory() };

async function use(device: { factory: IDBFactory }) {
  await closeDB();
  globalThis.indexedDB = device.factory;
}

function sameOriginRequest(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Origin', 'http://localhost');
  if (init.body instanceof Blob) headers.set('Content-Length', String(init.body.size));
  return new Request(`http://localhost${path}`, { ...init, headers });
}

beforeEach(() => {
  laptop.factory = new IDBFactory();
  phone.factory = new IDBFactory();
  d1 = createFakeD1();
  r2 = createFakeR2();
  server = createFakeServer({ DB: d1, BUCKET: r2, ALLOW_DEV_BYPASS: 'true' });
  requests = [];
  onRequest = () => undefined;
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const request = sameOriginRequest(path, init);
    requests.push(`${request.method} ${path}`);
    return (await onRequest(request)) ?? server.handle(request);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function importDoc(overrides: Partial<Parameters<typeof createDocWithContent>[0]> = {}) {
  return createDocWithContent({
    folderId: null,
    title: 'Manual',
    sourceType: 'pdf',
    originalName: 'manual.pdf',
    originalSize: 3,
    sections: [
      { title: 'One', markdown: '# One' },
      { title: 'Two', markdown: '# Two' },
    ],
    originalBlob: { blob: new Blob(['pdf']), mimeType: 'application/pdf' },
    ...overrides,
  });
}

const anchor = { start: 0, end: 3, quote: 'One', prefix: '', suffix: '' };

describe('syncing two devices', () => {
  it('carries folders, documents, annotations and progress to the other device', async () => {
    await use(laptop);
    const folder = await createFolder('Work');
    const doc = await importDoc({ folderId: folder.id });
    await createAnnotation({
      docId: doc.id,
      sectionId: doc.sections[0]!.id,
      anchor,
      note: 'Read this',
      color: 'blue',
    });
    await saveProgress(doc.id, doc.sections[1]!.id, 0.4);
    const result = await runSync();
    expect(result).toEqual({ pulled: 0, pushed: 7, failed: 0 });
    expect(await listOutbox()).toHaveLength(0);

    await use(phone);
    await runSync();
    expect((await listFolders(null)).map((f) => f.name)).toEqual(['Work']);
    expect((await listDocs(folder.id)).map((d) => d.title)).toEqual(['Manual']);
    expect((await getDocSections(doc.id)).map((s) => s.markdown)).toEqual(['# One', '# Two']);
    expect((await listAnnotationsByDoc(doc.id))[0]?.note).toBe('Read this');
  });

  it('downloads a missing file on demand and keeps it on the device', async () => {
    await use(laptop);
    const doc = await importDoc();
    await runSync();

    await use(phone);
    const key = `originals/${doc.id}.pdf`;
    expect(await resolveBlob(key)).toBeUndefined();
    expect(requests.filter((r) => r.includes('/api/blobs/') && r.startsWith('GET'))).toHaveLength(
      0,
    );

    await runSync();
    const [first, second] = await Promise.all([resolveBlob(key), resolveBlob(key)]);
    expect(await first!.text()).toBe('pdf');
    expect(second).toBe(first);
    expect(await getBlob(key)).toMatchObject({ docId: doc.id, kind: 'original' });
    expect(requests.filter((r) => r === `GET /api/blobs/${key}`)).toHaveLength(1);
  });

  it('does not download its own changes back', async () => {
    await use(laptop);
    await importDoc();
    await runSync();
    expect((await runSync()).pulled).toBe(0);
    const response = await server.handle(sameOriginRequest('/api/sync?since=0'));
    const { cursor } = (await response.json()) as { cursor: number };
    expect((await (await getDB()).get('meta', 'syncCursor'))?.value).toBe(cursor);
  });

  it('propagates deletions, frees storage everywhere and survives a late edit', async () => {
    await use(laptop);
    const folder = await createFolder('Old');
    const doc = await importDoc({ folderId: folder.id });
    await runSync();
    await use(phone);
    await runSync();
    await resolveBlob(`originals/${doc.id}.pdf`);

    await use(laptop);
    await deleteFolder(folder.id);
    expect(await getDocSections(doc.id)).toHaveLength(0);
    await runSync();
    await server.settle();
    expect(r2.objects.size).toBe(0);
    expect(d1.sqlite.prepare('SELECT COUNT(*) AS n FROM sections').get()).toEqual({ n: 0 });

    await use(phone);
    await saveSectionMarkdown(doc.id, doc.sections[0]!.id, '# Edited late');
    await renameFolder(folder.id, 'Still here?');
    await runSync();
    expect(await getDoc(doc.id)).toBeUndefined();
    expect(await listAllFolders()).toHaveLength(0);
    expect(await getBlob(`originals/${doc.id}.pdf`)).toBeUndefined();
    expect(await listOutbox()).toHaveLength(0);
    expect(d1.sqlite.prepare('SELECT COUNT(*) AS n FROM sections').get()).toEqual({ n: 0 });
  });

  it('keeps a document reachable when its folder was deleted elsewhere', async () => {
    await use(laptop);
    const folder = await createFolder('Shared');
    await runSync();
    await use(phone);
    await runSync();
    const doc = await importDoc();
    await moveDoc(doc.id, folder.id);

    await use(laptop);
    await deleteFolder(folder.id);
    await runSync();
    await use(phone);
    await runSync();
    expect((await listDocs(null)).map((d) => d.id)).toEqual([doc.id]);
  });

  it('never skips records from a device whose clock is behind', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await use(phone);
    vi.setSystemTime(2_000_000);
    await createFolder('Phone');
    await runSync();

    await use(laptop);
    vi.setSystemTime(1_000_000);
    await createFolder('Laptop');
    await runSync();

    await use(phone);
    vi.setSystemTime(2_000_500);
    await runSync();
    expect((await listFolders(null)).map((f) => f.name)).toEqual(['Laptop', 'Phone']);
  });

  it('lets an edit win over the version it was based on, despite clock skew', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await use(laptop);
    vi.setSystemTime(2_000_000);
    const folder = await createFolder('Draft');
    await runSync();

    await use(phone);
    vi.setSystemTime(1_000_000);
    await runSync();
    await renameFolder(folder.id, 'Final');
    await runSync();

    await use(laptop);
    await runSync();
    expect((await listFolders(null))[0]?.name).toBe('Final');
  });

  it('transfers libraries larger than one batch or page without losing records', async () => {
    await use(laptop);
    const sections = Array.from({ length: 620 }, (_, i) => ({
      title: `S${i}`,
      markdown: `${i} ${'x'.repeat(2_000)}`,
    }));
    const doc = await importDoc({ sections });
    await runSync();
    expect(requests.filter((r) => r.startsWith('POST')).length).toBeGreaterThan(5);

    await use(phone);
    requests = [];
    await runSync();
    expect(requests.length).toBeGreaterThan(1);
    expect((await getDocSections(doc.id)).map((s) => s.markdown)).toEqual(
      sections.map((s) => s.markdown),
    );
  });
});

describe('sync reliability', () => {
  it('keeps an edit made while its previous version was being sent', async () => {
    await use(laptop);
    const doc = await importDoc();
    const ann = await createAnnotation({
      docId: doc.id,
      sectionId: doc.sections[0]!.id,
      anchor,
      note: 'first',
      color: 'pink',
    });
    onRequest = async (request) => {
      if (request.method !== 'POST') return;
      onRequest = () => undefined;
      await updateAnnotation(ann.id, { note: 'second' });
    };
    await runSync();
    expect((await listOutbox()).map((e) => e.id)).toEqual([`annotation:${ann.id}`]);

    await runSync();
    await use(phone);
    await runSync();
    expect((await listAnnotationsByDoc(doc.id))[0]?.note).toBe('second');
  });

  it('shares a single run between concurrent callers', async () => {
    await use(laptop);
    await createFolder('Once');
    const [a, b] = await Promise.all([runSync(), runSync()]);
    expect(a).toBe(b);
    expect(requests.filter((r) => r.startsWith('POST'))).toHaveLength(1);
  });

  it('keeps refused records and files queued without blocking the rest', async () => {
    await use(laptop);
    const doc = await importDoc({
      sections: [
        { title: 'Huge', markdown: 'é'.repeat(1_000_000) },
        { title: 'Fine', markdown: 'ok' },
      ],
    });
    onRequest = (request) =>
      request.method === 'PUT' ? new Response('{}', { status: 413 }) : undefined;
    expect(await runSync()).toEqual({ pulled: 0, pushed: 2, failed: 2 });
    expect((await listOutbox()).map((e) => e.entityId).sort()).toEqual(
      [doc.sections[0]!.id, `originals/${doc.id}.pdf`].sort(),
    );
  });

  it.each([
    ['signed-out', () => new Response(null, { status: 401 })],
    ['unavailable', () => new Response(null, { status: 404 })],
    ['unavailable', () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })],
    ['failed', () => new Response(null, { status: 500 })],
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('reports a "%s" failure and preserves pending changes', async (kind, respond) => {
    await use(laptop);
    await createFolder('Pending');
    onRequest = respond;
    await expect(runSync()).rejects.toMatchObject({ kind });
    expect(await listOutbox()).toHaveLength(1);
  });

  it('stops syncing a document deleted before its first upload', async () => {
    await use(laptop);
    const doc = await importDoc();
    await deleteDoc(doc.id);
    expect((await listOutbox()).map((e) => e.id)).toEqual([`doc:${doc.id}`]);
  });
});

describe('API surface', () => {
  const push = (body: unknown, init: RequestInit = {}) =>
    server.handle(
      sameOriginRequest('/api/sync', {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
        ...init,
      }),
    );

  it('requires authentication on every route', async () => {
    const locked = createFakeServer({ DB: d1, BUCKET: r2 });
    for (const path of ['/api/sync', '/api/login', '/api/blobs/originals/a.pdf']) {
      expect((await locked.handle(new Request(`${ORIGIN}${path}`))).status).toBe(401);
    }
  });

  it('rejects writes coming from other sites', async () => {
    const foreign = { headers: { Origin: 'https://evil.test' } };
    const request = new Request('http://localhost/api/sync', {
      method: 'POST',
      body: '{}',
      ...foreign,
    });
    expect((await server.handle(request)).status).toBe(403);
    const noOrigin = new Request('http://localhost/api/sync', { method: 'POST', body: '{}' });
    expect((await server.handle(noOrigin)).status).toBe(403);
  });

  it('rejects malformed, oversized and invalid payloads', async () => {
    expect((await push('not json')).status).toBe(400);
    expect((await push('null')).status).toBe(400);
    expect((await push(`"${'x'.repeat(5 * 1024 * 1024)}"`)).status).toBe(413);
    expect((await server.handle(sameOriginRequest('/api/sync?since=abc'))).status).toBe(400);

    const folder = { id: 'ok', parentId: null, name: 'A', createdAt: 1, updatedAt: 1 };
    const response = await push({
      folders: [
        folder,
        { ...folder, id: '../bad' },
        { ...folder, id: 'date', deletedAt: 'yesterday' },
      ],
    });
    expect(await response.json()).toMatchObject({
      rev: 1,
      previousRev: 0,
      rejected: ['folder:../bad', 'folder:date'],
    });
  });

  it('serves the remaining records when a stored one is corrupted', async () => {
    await use(laptop);
    await importDoc();
    await runSync();
    d1.sqlite.exec("UPDATE docs SET sections_json = '{broken'");
    await use(phone);
    await runSync();
    expect((await listDocs(null))[0]?.sections).toEqual([]);
  });

  it('derives file types from the key and refuses unknown keys', async () => {
    const put = (key: string) =>
      server.handle(
        sameOriginRequest(`/api/blobs/${key}`, {
          method: 'PUT',
          body: new Blob(['<script>'], { type: 'text/html' }),
        }),
      );
    expect((await put('originals/doc-1.pdf')).status).toBe(200);
    expect(r2.objects.get('originals/doc-1.pdf')?.contentType).toBe('application/pdf');
    for (const key of [
      'originals/doc.html',
      'docs/d/assets/x.svg',
      'other/x.pdf',
      'originals/a/b.pdf',
    ]) {
      expect((await put(key)).status).toBe(400);
    }

    const original = await server.handle(sameOriginRequest('/api/blobs/originals/doc-1.pdf'));
    expect(original.headers.get('Content-Type')).toBe('application/pdf');
    expect(original.headers.get('Content-Disposition')).toBe('attachment');
  });

  it.each([
    ['/doc/1?section=2', 'http://localhost/doc/1?section=2'],
    ['//evil.test', 'http://localhost/'],
    ['https://evil.test/x', 'http://localhost/'],
    ['javascript:alert(1)', 'http://localhost/'],
    ['http://[', 'http://localhost/'],
  ])('redirects %s after login to %s', async (to, expected) => {
    const response = await server.handle(
      sameOriginRequest(`/api/login?to=${encodeURIComponent(to)}`),
    );
    expect(response.headers.get('Location')).toBe(expected);
  });
});
