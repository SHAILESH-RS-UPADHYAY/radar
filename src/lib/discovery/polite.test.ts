import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicPage } from '@/lib/net/public';
import { parseRobots, politeFetcher, SiteBlockedError } from './polite';

vi.mock('@/lib/net/public');
afterEach(() => vi.unstubAllEnvs());

describe('parseRobots', () => {
  it("obeys StartupMap's rules", () => {
    const robots = parseRobots(
      'User-agent: *\nAllow: /\nContent-Signal: search=yes\n# Private\nDisallow: /admin/\nDisallow: /api\nDisallow: /settings\n',
    );
    expect(robots.allows('/startup/pleo_dk')).toBe(true);
    expect(robots.allows('/sitemap.xml')).toBe(true);
    expect(robots.allows('/api/startups?page=2')).toBe(false);
    expect(robots.allows('/admin/')).toBe(false);
  });

  it('uses a group naming the bot over *, and a rule for another bot does not apply', () => {
    const robots = parseRobots('User-agent: Bytespider\nDisallow: /\n\nUser-agent: *\nDisallow: /private\n');
    expect(robots.allows('/company/acme')).toBe(true);
    expect(robots.allows('/private/x')).toBe(false);
    expect(parseRobots('User-agent: radar\nDisallow: /\n').allows('/x')).toBe(false);
  });

  it('handles wildcards, $ anchors, longest match and Crawl-delay', () => {
    const robots = parseRobots(
      'User-agent: *\nDisallow: /*.pdf$\nDisallow: /jobs\nAllow: /jobs/engineering\nCrawl-delay: 4\n',
    );
    expect(robots.allows('/files/cv.pdf')).toBe(false);
    expect(robots.allows('/files/cv.pdf?x=1')).toBe(true);
    expect(robots.allows('/jobs/sales')).toBe(false);
    expect(robots.allows('/jobs/engineering/berlin')).toBe(true);
    expect(robots.delayMs).toBe(4000);
    expect(parseRobots('').allows('/anything')).toBe(true);
  });

  it.each([
    ['/a*b*c', '/aXbYc', true],
    ['/a*b*c', '/abc/more', true],
    ['/a*b*c', '/acb', false],
    ['/*.pdf$', '/a.pdf.pdf', true],
    ['/ab*ba$', '/aba', false], // the two pieces may not share a letter
    ['/ab*ba$', '/abba', true],
    ['/jobs$', '/jobs', true],
    ['/jobs$', '/jobs/1', false],
    ['/jobs*$', '/jobs/1', true],
    ['*/private', '/x/private', true],
    ['/a.c', '/abc', false], // a dot is a dot
    ['/', '/', true],
  ])('%s against %s: %s', (rule, path, matches) => {
    expect(parseRobots('User-agent: *\nDisallow: ' + rule).allows(path)).toBe(!matches);
  });
});

describe('politeFetcher', () => {
  it('skips disallowed paths without requesting them, and stops at a 429', async () => {
    vi.mocked(publicPage).mockImplementation(async (url) => {
      if (url.endsWith('/robots.txt')) return { status: 200, url, text: 'User-agent: *\nDisallow: /api\n' };
      if (url.includes('/slow')) return { status: 429, url, text: '' };
      return { status: 200, url, text: '<html>ok</html>' };
    });
    const http = politeFetcher({ minIntervalMs: 0 });

    expect((await http.get('https://site.test/api/list')).status).toBe(0);
    expect((await http.get('https://site.test/page')).text).toBe('<html>ok</html>');
    await expect(http.get('https://site.test/slow')).rejects.toBeInstanceOf(SiteBlockedError);
    await expect(http.get('https://site.test/page')).rejects.toBeInstanceOf(SiteBlockedError);
    // robots.txt once, /page once, /slow once — nothing after the block, nothing under /api.
    const asked = vi.mocked(publicPage).mock.calls;
    expect(asked.map(([url]) => new URL(url).pathname)).toEqual(['/robots.txt', '/page', '/slow']);
    // StartupMap's key goes to StartupMap over https, and to nobody a redirect leads to.
    vi.stubEnv('STARTUPMAP_KEY', 'shared-key');
    const { headers } = asked[1][1];
    expect(headers(new URL('https://startupmap.one/x'))).toHaveProperty('x-radar-key', 'shared-key');
    for (const other of ['http://startupmap.one/', 'https://startupmap.one.evil.test/', 'https://site.test/'])
      expect(headers(new URL(other)), other).not.toHaveProperty('x-radar-key');
  });
});
