import { describe, it, expect } from 'vitest';
import { verifyAccessRequest } from '../_lib/auth';
import { isValidBlobKey } from './blobs/[[key]]';

describe('Cloudflare Functions security guards', () => {
  it('fails closed when Access JWT header is missing on non-localhost hosts', async () => {
    const req = new Request('https://docshelf.pages.dev/api/sync');
    const result = await verifyAccessRequest(req, { ALLOW_DEV_BYPASS: 'true' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(401);
  });

  it('fails closed on localhost when ALLOW_DEV_BYPASS is not enabled', async () => {
    const req = new Request('http://localhost:8788/api/sync');
    const result = await verifyAccessRequest(req, { ALLOW_DEV_BYPASS: 'false' });
    expect(result.ok).toBe(false);
  });

  it('allows localhost only when ALLOW_DEV_BYPASS is explicitly true', async () => {
    const req = new Request('http://localhost:8788/api/sync');
    const result = await verifyAccessRequest(req, { ALLOW_DEV_BYPASS: 'true' });
    expect(result).toEqual({ ok: true, subject: 'local-dev' });
  });

  it('validates R2 blob keys strictly against path traversal and unsafe extensions', () => {
    expect(isValidBlobKey('originals/doc-123_abc.pdf')).toBe(true);
    expect(isValidBlobKey('docs/doc-123/assets/img_1.png')).toBe(true);
    expect(isValidBlobKey('../secret.pdf')).toBe(false);
    expect(isValidBlobKey('docs/doc-123/assets/xss.svg')).toBe(false);
    expect(isValidBlobKey('docs/doc-123/assets/page.html')).toBe(false);
    expect(isValidBlobKey('arbitrary/path.bin')).toBe(false);
  });
});
