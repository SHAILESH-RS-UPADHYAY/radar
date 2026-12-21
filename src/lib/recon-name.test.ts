// Recon is the product name; scout stays the internal name (the flag, the tables, /api/scout and the pm2 worker).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

const src = path.resolve(__dirname, '..');
const pages = path.join(src, 'app', '(dashboard)');

describe('Recon, formerly Scout', () => {
  it('has its page at /recon and none at /scout', () => {
    expect(existsSync(path.join(pages, 'recon', 'page.tsx'))).toBe(true);
    expect(existsSync(path.join(pages, 'scout'))).toBe(false);
  });

  it('sends /scout and every path under it to /recon for good', async () => {
    expect(await nextConfig.redirects!()).toContainEqual({
      source: '/scout/:path*',
      destination: '/recon',
      permanent: true,
    });
  });

  it('shows the old name on no page or component', () => {
    const shown = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.split(path.sep).includes('pv'))
      .filter((f) => /\bScout\b|\bSCOUT\b/.test(readFileSync(path.join(src, f), 'utf8')));
    expect(shown).toEqual([]);
  });
});
