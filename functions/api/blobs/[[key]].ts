import { verifyAccessRequest } from '../../_lib/auth';
import { jsonResponse, type Env } from '../../_lib/env';

const BLOB_KEY_PATTERN =
  /^(?:originals\/[a-zA-Z0-9_-]+\.(?:md|pdf|docx|epub)|docs\/[a-zA-Z0-9_-]+\/assets\/[a-zA-Z0-9_-]+\.(?:png|jpg|webp|gif|avif))$/;

const MAX_BLOB_BYTES = 100 * 1024 * 1024;

export function isValidBlobKey(key: string): boolean {
  return BLOB_KEY_PATTERN.test(key);
}

function extractKey(params: Record<string, string | string[]>): string {
  const raw = params.key;
  if (Array.isArray(raw)) return raw.join('/');
  return raw ?? '';
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAccessRequest(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);
  if (!env.BUCKET) return jsonResponse({ error: 'R2 bucket binding not configured' }, 503);

  const key = extractKey(params);
  if (!isValidBlobKey(key)) return jsonResponse({ error: 'Invalid blob key' }, 400);

  const object = await env.BUCKET.get(key);
  if (!object) return jsonResponse({ error: 'Not found' }, 404);

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAccessRequest(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);
  if (!env.BUCKET) return jsonResponse({ error: 'R2 bucket binding not configured' }, 503);

  const key = extractKey(params);
  if (!isValidBlobKey(key)) return jsonResponse({ error: 'Invalid blob key' }, 400);

  const lengthHeader = Number(request.headers.get('Content-Length') ?? '0');
  if (lengthHeader > MAX_BLOB_BYTES) {
    return jsonResponse({ error: 'Payload too large' }, 413);
  }

  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BLOB_BYTES) {
    return jsonResponse({ error: 'Payload too large' }, 413);
  }

  const contentType = request.headers.get('Content-Type') ?? 'application/octet-stream';
  await env.BUCKET.put(key, body, {
    httpMetadata: { contentType },
  });

  return jsonResponse({ ok: true, key, size: body.byteLength });
};

export const onRequestDelete: PagesFunction<Env> = async ({ request, env, params }) => {
  const auth = await verifyAccessRequest(request, env);
  if (!auth.ok) return jsonResponse({ error: auth.reason }, auth.status);
  if (!env.BUCKET) return jsonResponse({ error: 'R2 bucket binding not configured' }, 503);

  const key = extractKey(params);
  if (!isValidBlobKey(key)) return jsonResponse({ error: 'Invalid blob key' }, 400);

  await env.BUCKET.delete(key);
  return jsonResponse({ ok: true });
};
