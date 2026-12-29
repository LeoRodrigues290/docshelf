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
}

interface AccessKey extends JsonWebKey {
  kid?: string;
}

export type AuthResult = { ok: true } | { ok: false; status: number; reason: string };

const KEY_CACHE_TTL_MS = 10 * 60 * 1000;
const KEY_REFRESH_COOLDOWN_MS = 30 * 1000;
const CLOCK_SKEW_SECONDS = 60;
const SIGNATURE_ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

let keyCache: { domain: string; fetchedAt: number; keys: AccessKey[] } | null = null;

function reject(status: number, reason: string): AuthResult {
  return { ok: false, status, reason };
}

function decodeBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
}

function decodeJson<T>(input: string): T {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(input))) as T;
}

async function refreshKeys(domain: string): Promise<AccessKey[]> {
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access keys request failed (${res.status})`);
  const { keys } = (await res.json()) as { keys?: AccessKey[] };
  keyCache = { domain, fetchedAt: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return keyCache.keys;
}

async function findSigningKey(domain: string, kid: string): Promise<AccessKey | undefined> {
  const cached = keyCache?.domain === domain ? keyCache : null;
  const age = cached ? Date.now() - cached.fetchedAt : Infinity;
  if (cached && age < KEY_CACHE_TTL_MS) {
    const key = cached.keys.find((k) => k.kid === kid);
    // An unknown key usually means Access rotated them. The cooldown keeps forged tokens from
    // turning every request into an outbound fetch.
    if (key || age < KEY_REFRESH_COOLDOWN_MS) return key;
  }
  return (await refreshKeys(domain)).find((k) => k.kid === kid);
}

function isLocalRequest(request: Request): boolean {
  const { hostname } = new URL(request.url);
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export async function verifyAccessRequest(request: Request, env: Env): Promise<AuthResult> {
  if (env.ALLOW_DEV_BYPASS === 'true' && isLocalRequest(request)) return { ok: true };

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return reject(401, 'Missing Cloudflare Access token');
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return reject(500, 'Cloudflare Access is not configured');
  }

  const [headerPart, payloadPart, signaturePart, ...extra] = token.split('.');
  if (!headerPart || !payloadPart || !signaturePart || extra.length > 0) {
    return reject(401, 'Malformed token');
  }

  try {
    const header = decodeJson<JwtHeader>(headerPart);
    const payload = decodeJson<JwtPayload>(payloadPart);
    if (header.alg !== 'RS256' || !header.kid) return reject(401, 'Unsupported token algorithm');

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) return reject(401, 'Token expired');
    if (typeof payload.nbf === 'number' && payload.nbf > now + CLOCK_SKEW_SECONDS) {
      return reject(401, 'Token not yet valid');
    }

    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(env.ACCESS_AUD)) return reject(403, 'Invalid audience');

    const domain = env.ACCESS_TEAM_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    if (payload.iss !== `https://${domain}`) return reject(403, 'Invalid issuer');

    const jwk = await findSigningKey(domain, header.kid);
    if (!jwk) return reject(401, 'Unknown signing key');

    const key = await crypto.subtle.importKey('jwk', jwk, SIGNATURE_ALGORITHM, false, ['verify']);
    const isValid = await crypto.subtle.verify(
      SIGNATURE_ALGORITHM,
      key,
      decodeBase64Url(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    );
    return isValid ? { ok: true } : reject(401, 'Invalid token signature');
  } catch {
    return reject(401, 'Token verification failed');
  }
}
