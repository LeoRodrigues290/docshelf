import type { Env } from '../_lib/env';

function resolveReturnUrl(returnTo: string | null, origin: string): string {
  try {
    const target = new URL(returnTo ?? '/', origin);
    if (target.origin === origin) return target.href;
  } catch {
    // Malformed targets fall back to the library.
  }
  return `${origin}/`;
}

// Reaching this route means Cloudflare Access has already renewed the session.
export const onRequestGet: PagesFunction<Env> = ({ request }) => {
  const { origin, searchParams } = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: {
      Location: resolveReturnUrl(searchParams.get('to'), origin),
      'Cache-Control': 'no-store',
    },
  });
};
