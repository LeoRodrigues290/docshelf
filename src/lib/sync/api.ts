export type SyncFailure = 'offline' | 'signed-out' | 'unavailable' | 'failed';

export class SyncError extends Error {
  constructor(
    readonly kind: SyncFailure,
    message: string,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

function classifyFailure(response: Response): SyncFailure | null {
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
    return 'signed-out';
  }
  // Hosts without the sync backend answer with an error page, or with the app shell itself.
  const isHtml = response.headers.get('Content-Type')?.startsWith('text/html');
  if ([404, 405, 503].includes(response.status) || (response.ok && isHtml)) return 'unavailable';
  return response.ok ? null : 'failed';
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  // Makes Cloudflare Access answer an expired session with a 401 instead of a login redirect.
  headers.set('X-Requested-With', 'XMLHttpRequest');

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, redirect: 'manual' });
  } catch {
    throw new SyncError('offline', 'The sync server could not be reached');
  }

  const failure = classifyFailure(response);
  if (failure) throw new SyncError(failure, `${path} responded with ${response.status}`);
  return response;
}

// A full-page navigation is the only way to reach the Access login; `/api/login` sends the
// browser back to where it was once the session is renewed.
export function signInUrl(returnTo: string): string {
  return `/api/login?to=${encodeURIComponent(returnTo)}`;
}
