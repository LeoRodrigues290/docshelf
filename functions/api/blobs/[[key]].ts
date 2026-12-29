import { describeBlobKey } from '../../_lib/blobKeys';
import type { Env } from '../../_lib/env';
import { errorResponse, jsonResponse } from '../../_lib/http';

const MAX_BLOB_BYTES = 95 * 1024 * 1024;

function readKey(params: Record<string, string | string[]>): string {
  return [params.key ?? ''].flat().join('/');
}

export const onRequestGet: PagesFunction<Env> = async ({ env, params }) => {
  if (!env.BUCKET) return errorResponse('R2 bucket binding not configured', 503);
  const key = readKey(params);
  const info = describeBlobKey(key);
  if (!info) return errorResponse('Invalid blob key', 400);

  const object = await env.BUCKET.get(key);
  if (!object) return errorResponse('Not found', 404);

  return new Response(object.body, {
    headers: {
      'Content-Type': info.contentType,
      'Content-Length': String(object.size),
      'Content-Disposition': info.isOriginal ? 'attachment' : 'inline',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.BUCKET) return errorResponse('R2 bucket binding not configured', 503);
  const key = readKey(params);
  const info = describeBlobKey(key);
  if (!info) return errorResponse('Invalid blob key', 400);

  const size = Number(request.headers.get('Content-Length') ?? NaN);
  if (!request.body || !Number.isInteger(size)) return errorResponse('Length required', 411);
  if (size > MAX_BLOB_BYTES) return errorResponse('Payload too large', 413);

  await env.BUCKET.put(key, request.body, { httpMetadata: { contentType: info.contentType } });
  return jsonResponse({ ok: true });
};
