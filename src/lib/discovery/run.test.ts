import { describe, expect, it } from 'vitest';
import { feedFromWebsite, mayRetarget, nameFromSlug, ycRows, type YcCompany } from './run';

const yc = (slug: string, all_locations: string, extra: Partial<YcCompany> = {}): YcCompany => ({
  slug,
  name: slug.toUpperCase(),
  website: 'https://' + slug + '.com',
  all_locations,
  status: 'Active',
  ...extra,
});

describe('ycRows', () => {
  it('queues active YC companies by website, your cities and remote first, then India', () => {
    const rows = ycRows(
      [
        yc('blr', 'Bengaluru, Karnataka, India'),
        yc('anywhere', 'Remote'),
        yc('pune', 'Pune, Maharashtra, India'),
        yc('sf', 'San Francisco, CA, USA'),
        yc('gone', 'Remote', { status: 'Inactive' }),
        yc('nosite', 'Remote', { website: null }),
      ],
      ['Bengaluru', 'Remote'],
    );
    expect(rows.map((r) => [r.source_ref, r.priority])).toEqual([
      ['blr', 2],
      ['anywhere', 2],
      ['pune', 1],
      ['sf', 0],
    ]);
    expect(rows[0]).toMatchObject({ source: 'yc', name: 'BLR', website: 'https://blr.com' });
  });
});

describe('mayRetarget', () => {
  it('lets a found board replace an untracked or a retired one, never a live one or a seed', () => {
    expect(mayRetarget({ ats_provider: 'custom', is_active: true }, false)).toBe(true);
    expect(mayRetarget({ ats_provider: 'greenhouse', is_active: false }, false)).toBe(true);
    expect(mayRetarget({ ats_provider: 'greenhouse', is_active: true }, false)).toBe(false);
    expect(mayRetarget({ ats_provider: 'lever', is_active: false }, true)).toBe(false);
  });
});

describe('nameFromSlug', () => {
  it('turns a StartupMap slug into the name to look a board up by', () => {
    expect(nameFromSlug('condor_energy_fr')).toBe('Condor Energy');
    expect(nameFromSlug('Combinely_gb')).toBe('Combinely');
    expect(nameFromSlug('mistral-ai')).toBe('Mistral Ai');
  });
});

describe('feedFromWebsite', () => {
  const site = (pages: Record<string, string>) => ({
    get: async (url: string) => ({ status: url in pages ? 200 : 404, url, text: pages[url] ?? '' }),
  });

  it('follows the careers link to the board', async () => {
    const http = site({
      'https://acme.io': '<a href="/company/careers">Careers</a>',
      'https://acme.io/company/careers': '<a href="https://jobs.lever.co/acme/1">Engineer</a>',
    });
    expect(await feedFromWebsite(http, 'https://acme.io', 'Acme')).toEqual({ provider: 'lever', identifier: 'acme' });
  });

  it('reads a board named only inside a script of the careers page', async () => {
    const http = site({
      'https://acme.io': '<a href="/careers">Careers</a>',
      'https://acme.io/careers':
        '<script>window.jobs = "https:\\/\\/jobs.ashbyhq.com\\/Acme%20Labs\\/1f8a4cbb"</script>',
    });
    expect(await feedFromWebsite(http, 'https://acme.io', 'Acme Labs')).toEqual({
      provider: 'ashby',
      identifier: 'acme labs',
    });
    expect(await feedFromWebsite(site({ 'https://acme.io': '<p>Hello</p>' }), 'https://acme.io', 'Acme')).toBeNull();
  });
});
