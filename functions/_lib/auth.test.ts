// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const TEAM = 'team.cloudflareaccess.com';
const AUD = 'audience-tag';
const ENV = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const ALGORITHM = {
  name: 'RSASSA-PKCS1-v1_5',
  hash: 'SHA-256',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
};

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

let keyPair: CryptoKeyPair;
let publicJwk: JsonWebKey;
let publishedKids: string[];
let verifyAccessRequest: typeof import('./auth').verifyAccessRequest;
const fetchKeys = vi.fn(async () =>
  Response.json({ keys: publishedKids.map((kid) => ({ ...publicJwk, kid })) }),
);

async function createToken(claims: object = {}, header: object = {}, signer = keyPair.privateKey) {
  const head = encode({ alg: 'RS256', kid: 'key-1', ...header });
  const body = encode({ aud: [AUD], iss: `https://${TEAM}`, exp: now() + 60, ...claims });
  const signature = await crypto.subtle.sign(
    ALGORITHM.name,
    signer,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${Buffer.from(signature).toString('base64url')}`;
}

function verify(token?: string, env: object = ENV, url = 'https://docshelf.test/api/sync') {
  const headers = token ? { 'Cf-Access-Jwt-Assertion': token } : undefined;
  return verifyAccessRequest(new Request(url, { headers }), env);
}

beforeAll(async () => {
  keyPair = (await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])) as CryptoKeyPair;
  publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
});

beforeEach(async () => {
  publishedKids = ['key-1'];
  fetchKeys.mockClear();
  vi.stubGlobal('fetch', fetchKeys);
  vi.resetModules();
  ({ verifyAccessRequest } = await import('./auth'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('verifyAccessRequest', () => {
  it('accepts a valid Access token', async () => {
    expect(await verify(await createToken())).toEqual({ ok: true });
  });

  it.each([
    ['expired', { exp: 1 }, {}, 401],
    ['without expiration', { exp: undefined }, {}, 401],
    ['not yet valid', { nbf: now() + 3600 }, {}, 401],
    ['for another application', { aud: ['other'] }, {}, 403],
    ['from another issuer', { iss: 'https://evil.cloudflareaccess.com' }, {}, 403],
    ['with an unsupported algorithm', {}, { alg: 'none' }, 401],
    ['with an unknown key', {}, { kid: 'other' }, 401],
  ])('rejects a token %s', async (_label, claims, header, status) => {
    expect(await verify(await createToken(claims, header))).toMatchObject({ ok: false, status });
  });

  it('rejects a tampered payload, a foreign signature and malformed tokens', async () => {
    const [head, , signature] = (await createToken()).split('.');
    const forged = encode({ aud: [AUD], iss: `https://${TEAM}`, exp: now() + 9999 });
    expect(await verify(`${head}.${forged}.${signature}`)).toMatchObject({ status: 401 });

    const stranger = (await crypto.subtle.generateKey(ALGORITHM, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    expect(await verify(await createToken({}, {}, stranger.privateKey))).toMatchObject({
      status: 401,
    });
    expect(await verify('not-a-jwt')).toMatchObject({ status: 401 });
  });

  it('fails closed without a token, without configuration or when keys are unreachable', async () => {
    expect(await verify()).toMatchObject({ ok: false, status: 401 });
    expect(await verify(await createToken(), {})).toMatchObject({ ok: false, status: 500 });
    fetchKeys.mockResolvedValueOnce(new Response(null, { status: 500 }));
    expect(await verify(await createToken())).toMatchObject({ ok: false, status: 401 });
  });

  it('refetches keys after a rotation, at most once per cooldown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    expect(await verify(await createToken())).toEqual({ ok: true });
    publishedKids = ['key-2'];

    expect(await verify(await createToken({}, { kid: 'key-2' }))).toMatchObject({ ok: false });
    expect(fetchKeys).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 31_000);
    expect(await verify(await createToken({}, { kid: 'key-2' }))).toEqual({ ok: true });
    expect(fetchKeys).toHaveBeenCalledTimes(2);
  });

  it('bypasses authentication only on localhost and only when enabled', async () => {
    const bypass = { ALLOW_DEV_BYPASS: 'true' };
    expect(await verify(undefined, bypass, 'http://localhost:8788/api/sync')).toEqual({ ok: true });
    expect(await verify(undefined, bypass)).toMatchObject({ ok: false });
    expect(await verify(undefined, bypass, 'https://localhost.evil.test/')).toMatchObject({
      ok: false,
    });
    expect(
      await verify(undefined, { ALLOW_DEV_BYPASS: 'false' }, 'http://localhost:8788/'),
    ).toMatchObject({ ok: false });
  });
});
