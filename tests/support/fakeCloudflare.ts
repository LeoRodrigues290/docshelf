import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { onRequest as middleware } from '../../functions/api/_middleware';
import * as blobsRoute from '../../functions/api/blobs/[[key]]';
import * as loginRoute from '../../functions/api/login';
import * as syncRoute from '../../functions/api/sync';
import type { Env } from '../../functions/_lib/env';

export const ORIGIN = 'https://docshelf.test';

class FakeStatement {
  constructor(
    private readonly sqlite: DatabaseSync,
    private readonly sql: string,
    private readonly values: SQLInputValue[] = [],
  ) {}

  bind(...values: SQLInputValue[]) {
    return new FakeStatement(this.sqlite, this.sql, values);
  }

  run() {
    return { success: true, results: this.sqlite.prepare(this.sql).all(...this.values) };
  }

  async all() {
    return this.run();
  }
}

// Runs the real migrations and queries on SQLite, the engine behind D1.
export function createFakeD1() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('migrations').sort()) {
    sqlite.exec(readFileSync(`migrations/${file}`, 'utf8'));
  }
  return {
    sqlite,
    prepare: (sql: string) => new FakeStatement(sqlite, sql),
    async batch(statements: FakeStatement[]) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) => s.run());
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export function createFakeR2() {
  const objects = new Map<string, { bytes: ArrayBuffer; contentType?: string }>();
  return {
    objects,
    async get(key: string) {
      const found = objects.get(key);
      return found && { body: found.bytes, size: found.bytes.byteLength };
    },
    async put(
      key: string,
      body: ReadableStream,
      options?: { httpMetadata?: { contentType?: string } },
    ) {
      const bytes = await new Response(body).arrayBuffer();
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
    },
    async list({ prefix }: { prefix: string }) {
      const keys = [...objects.keys()].filter((key) => key.startsWith(prefix));
      return { objects: keys.map((key) => ({ key })), truncated: false };
    },
    async delete(keys: string[]) {
      keys.forEach((key) => objects.delete(key));
    },
  };
}

type Handler = (context: unknown) => Response | Promise<Response>;

const ROUTES: { pattern: RegExp; handlers: Record<string, unknown> }[] = [
  { pattern: /^\/api\/sync$/, handlers: syncRoute },
  { pattern: /^\/api\/login$/, handlers: loginRoute },
  { pattern: /^\/api\/blobs\/(.+)$/, handlers: blobsRoute },
];

// Dispatches a request through the middleware chain the way Pages Functions does.
export function createFakeServer(env: Record<string, unknown>) {
  const background: Promise<unknown>[] = [];

  async function handle(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const route = ROUTES.find((r) => r.pattern.test(pathname));
    const method = request.method[0] + request.method.slice(1).toLowerCase();
    const handler = route?.handlers[`onRequest${method}`];
    if (!route || !handler) return new Response('Not found', { status: 404 });

    const params = { key: route.pattern.exec(pathname)?.[1]?.split('/') ?? [] };
    const chain = [...middleware, handler] as Handler[];
    const dispatch = async (index: number): Promise<Response> =>
      chain[index]!({
        request,
        env: env as Env,
        params,
        waitUntil: (task: Promise<unknown>) => background.push(task),
        next: () => dispatch(index + 1),
      });
    return dispatch(0);
  }

  return { handle, settle: () => Promise.all(background) };
}
