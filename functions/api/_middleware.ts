import { verifyAccessRequest } from '../_lib/auth';
import type { Env } from '../_lib/env';
import { errorResponse } from '../_lib/http';

const handleErrors: PagesFunction<Env> = async ({ next }) => {
  try {
    return await next();
  } catch (err) {
    console.error(err);
    return errorResponse('Internal error', 500);
  }
};

const authenticate: PagesFunction<Env> = async ({ request, env, next }) => {
  const auth = await verifyAccessRequest(request, env);
  return auth.ok ? next() : errorResponse(auth.reason, auth.status);
};

// The session lives in a cookie, so writes must prove they come from the app itself.
const rejectCrossSiteWrites: PagesFunction<Env> = async ({ request, next }) => {
  const isRead = request.method === 'GET' || request.method === 'HEAD';
  if (!isRead && request.headers.get('Origin') !== new URL(request.url).origin) {
    return errorResponse('Cross-site request rejected', 403);
  }
  return next();
};

export const onRequest = [handleErrors, authenticate, rejectCrossSiteWrites];
