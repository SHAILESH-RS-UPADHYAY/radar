import { describe, expect, it, vi } from 'vitest';

vi.mock('@clerk/nextjs/server', () => ({ clerkMiddleware: (f: unknown) => f, createRouteMatcher: () => () => false }));
import { crossSiteWrite } from './proxy';
import { SITE_URL } from '@/lib/site';

const req = (method: string, path: string, origin?: string) =>
  new Request('https://radar-jobs.tech' + path, {
    method,
    headers: { host: 'radar-jobs.tech', ...(origin ? { origin } : {}) },
  });

describe('cross-site writes to the API', () => {
  it('refuses another site, a sandboxed page, and a bad origin', () => {
    expect(crossSiteWrite(req('POST', '/api/vault', 'https://evil.example'))).toBe(true);
    expect(crossSiteWrite(req('DELETE', '/api/settings/answers?id=1', 'null'))).toBe(true);
    expect(crossSiteWrite(req('PATCH', '/api/scout/inbox', 'https://radar-jobs.tech.evil.example'))).toBe(true);
  });
  it('lets RADAR itself, the extension, servers and every read through', () => {
    expect(crossSiteWrite(req('POST', '/api/vault', 'https://radar-jobs.tech'))).toBe(false);
    // nginx passing the upstream address as Host
    const behind = new Request('http://127.0.0.1:3000/api/vault', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3000',
        origin: SITE_URL,
      },
    });
    expect(crossSiteWrite(behind)).toBe(false);
    expect(crossSiteWrite(req('POST', '/api/vault', 'chrome-extension://abcdef'))).toBe(false);
    expect(crossSiteWrite(req('POST', '/api/vault', 'moz-extension://abc-def'))).toBe(false);
    expect(crossSiteWrite(req('POST', '/api/webhook/clerk'))).toBe(false);
    expect(crossSiteWrite(req('GET', '/api/vault', 'https://evil.example'))).toBe(false);
    expect(crossSiteWrite(req('POST', '/sign-in', 'https://evil.example'))).toBe(false);
  });
});
