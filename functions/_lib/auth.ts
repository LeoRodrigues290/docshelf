import type { Env } from './env';

interface JwtHeader {
  alg?: string;
  kid?: string;
}

interface JwtPayload {
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  email?: string;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
}

let cachedCerts: { domain: string; fetchedAt: number; keys: JwkKey[] } | null = null;
const CERT_CACHE_TTL_MS = 10 * 60 * 1000;

function base64UrlToBytes(input: string): Uint8Array {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function fetchAccessKeys(teamDomain: string): Promise<JwkKey[]> {
  const now = Date.now();
  if (
    cachedCerts &&
    cachedCerts.domain === teamDomain &&
    now - cachedCerts.fetchedAt < CERT_CACHE_TTL_MS
  ) {
    return cachedCerts.keys;
  }
  const cleanDomain = teamDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const res = await fetch(`https://${cleanDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('Failed to fetch Cloudflare Access JWKS');
  const data = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedCerts = { domain: teamDomain, fetchedAt: now, keys };
  return keys;
}

export async function verifyAccessRequest(
  request: Request,
  env: Env,
): Promise<{ ok: true; subject: string } | { ok: false; status: number; reason: string }> {
  const url = new URL(request.url);
  const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';

  if (env.ALLOW_DEV_BYPASS === 'true' && isLocalhost) {
    return { ok: true, subject: 'local-dev' };
  }

  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) {
    return { ok: false, status: 401, reason: 'Missing Cloudflare Access token' };
  }

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return { ok: false, status: 500, reason: 'Cloudflare Access is not configured' };
  }

  const parts = jwt.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, reason: 'Malformed token' };
  }

  try {
    const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64))) as JwtHeader;
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(payloadB64)),
    ) as JwtPayload;

    if (header.alg !== 'RS256' || !header.kid) {
      return { ok: false, status: 401, reason: 'Unsupported token algorithm' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return { ok: false, status: 401, reason: 'Token expired' };
    }
    if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 60) {
      return { ok: false, status: 401, reason: 'Token not yet valid' };
    }

    const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    if (!audList.includes(env.ACCESS_AUD)) {
      return { ok: false, status: 403, reason: 'Invalid audience' };
    }

    const cleanDomain = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (payload.iss !== `https://${cleanDomain}`) {
      return { ok: false, status: 403, reason: 'Invalid issuer' };
    }

    const keys = await fetchAccessKeys(cleanDomain);
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      return { ok: false, status: 401, reason: 'Unknown signing key' };
    }

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signature = base64UrlToBytes(sigB64);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signature.slice(),
      data,
    );

    if (!valid) {
      return { ok: false, status: 401, reason: 'Invalid token signature' };
    }

    return { ok: true, subject: payload.email ?? 'authenticated' };
  } catch {
    return { ok: false, status: 401, reason: 'Token verification failed' };
  }
}
