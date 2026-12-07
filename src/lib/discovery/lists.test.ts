import { describe, expect, it } from 'vitest';
import { hnName, hnRows, hwwRows, placePriority, wsmCompanies, wsmRows } from './lists';
import { nameMatches, sameSite } from './ats';

describe('hnRows', () => {
  it('keeps posts that link an ATS board, named from the first "|" field', () => {
    const rows = hnRows(
      [
        {
          text: 'Legora | Software Engineer | Remote (EU, India) | <a href="https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;legora">apply</a>',
        },
        { text: 'Acme | Backend | NYC | email jobs@acme.com' },
        { text: 'Legora again <a href="https://jobs.ashbyhq.com/legora/123">job</a>' },
      ],
      ['Pune'],
    );
    expect(rows).toEqual([
      {
        source: 'hn',
        source_ref: 'ashby:legora',
        name: 'Legora',
        website: 'https://jobs.ashbyhq.com/legora',
        priority: 1,
      },
    ]);
  });
});

describe('hwwRows', () => {
  it('reads "- [Name](link) | Location | notes" lines', () => {
    const readme = [
      '# Hiring Without Whiteboards',
      '- [Aalyria](https://ats.rippling.com/aalyria-careers/jobs) | Remote | Timeboxed design exercise',
      '- [Acme](https://acme.io/careers/?ref=hww) | Pune, India | Take-home',
      'Not a company line',
    ].join('\n');
    const rows = hwwRows(readme, ['Pune']);
    expect(rows.map((r) => [r.name, r.website, r.priority])).toEqual([
      ['Aalyria', 'https://ats.rippling.com/aalyria-careers/jobs', 1],
      ['Acme', 'https://acme.io/careers', 2],
    ]);
  });
});

describe('placePriority', () => {
  it('ranks your cities over India and remote', () => {
    expect(placePriority('Bengaluru', ['Bengaluru'])).toBe(2);
    expect(placePriority('Hyderabad, India', ['Pune'])).toBe(1);
    expect(placePriority('REMOTE', [])).toBe(1);
    expect(placePriority('New York', ['Pune'])).toBe(0);
  });
});

describe('guess proof helpers', () => {
  it('matches board names exactly or by a 4+ letter prefix', () => {
    expect(nameMatches('Stripe', 'stripe')).toBe('exact');
    expect(nameMatches('Palantir Technologies', 'Palantir')).toBe('prefix');
    expect(nameMatches('Fe', 'Feather')).toBeNull();
    expect(nameMatches('Seam', 'Feather')).toBeNull();
  });
  it('treats a site, its www and its subdomains as the same site', () => {
    expect(sameSite('https://legora.com/careers', 'www.legora.com')).toBe(true);
    expect(sameSite('https://jobs.acme.io', 'https://acme.io')).toBe(true);
    expect(sameSite('https://acme.io', 'https://acme.com')).toBe(false);
    expect(sameSite(null, 'acme.io')).toBe(false);
  });
});

describe('wsmCompanies', () => {
  // The page ships the list as a JS string holding JSON: quotes inside a name are escaped twice, apostrophes once.
  const list = String.raw`{"meta":{"companyCount":1},"companies":[{"name":"O\'Neil \\"AI\\"","domain":"oneil.ai","country":"Ireland"}]}`;
  const script = `(e,a,o)=>{a.exports=JSON.parse('{"decoy":true}')},4985,(e,a,o)=>{a.exports=JSON.parse('${list}')},90317`;

  it('reads the company list out of the script that holds it', () => {
    expect(wsmCompanies(script)).toEqual([{ name: 'O\'Neil "AI"', domain: 'oneil.ai', country: 'Ireland' }]);
  });

  it('gives null for a script without the list', () => {
    expect(wsmCompanies('console.log("hello")')).toBeNull();
    expect(wsmCompanies(`a.exports=JSON.parse('{"decoy":true}')`)).toBeNull();
  });
});

describe('wsmRows', () => {
  const co = (name: string, country: string, sectors: string[], extra: object = {}) => ({
    name,
    domain: name.toLowerCase() + '.com',
    sectors,
    city: 'City',
    region: 'Region',
    country,
    roundLabel: 'Seed',
    ...extra,
  });

  it('queues companies by website: Europe, the USA and Australia first, software and AI ahead of the rest', () => {
    const rows = wsmRows(
      [
        co('Usai', 'United States', ['ai', 'health']),
        co('Dutchbio', 'The Netherlands', ['health']),
        co('Aussie', 'Australia', ['devtools']),
        co('Blr', 'India', ['ai'], { city: 'Bengaluru' }),
        co('Pune', 'India', ['fintech'], { city: 'Pune' }),
        co('Tokyo', 'Japan', ['ai']),
        co('Nosite', 'United States', ['ai'], { domain: null }),
        co('Usai', 'United States', ['ai']),
      ],
      ['Pune'],
    );
    expect(rows.map((r) => [r.source_ref, r.priority])).toEqual([
      ['usai.com', 3],
      ['dutchbio.com', 2],
      ['aussie.com', 3],
      ['blr.com', 1],
      ['pune.com', 2],
      ['tokyo.com', 0],
    ]);
    expect(rows[0]).toEqual({
      source: 'wsm',
      source_ref: 'usai.com',
      name: 'Usai',
      website: 'https://usai.com',
      priority: 3,
      city: 'City',
      country: 'United States',
      sector: 'ai, health',
      funding_stage: 'Seed',
    });
  });
});

describe('hnName', () => {
  it('keeps a plain company name and drops links and "is hiring"', () => {
    expect(hnName('Tonic AI ( https://tonic.ai ) | Remote', 'tonicai')).toBe('Tonic AI');
    expect(hnName('Addepar is hiring a Software Engineering Manager', 'addepar1')).toBe('Addepar');
    expect(hnName('Proton:Senior Foundation Engineer (Drive):Geneva', 'proton')).toBe('Proton');
  });
  it('falls back to the board slug when the post opens with a sentence', () => {
    expect(hnName("Overjoyed to partner with Menlo Research's brilliant founders to recruit", 'menlo')).toBe('Menlo');
    expect(hnName('Do you want to work on distributed systems? We are building', 'orkes')).toBe('Orkes');
    expect(hnName('ONSITE(Monday-Thursday), REMOTE(Fridays)', 'workwear/wd503/Careers')).toBe('Workwear');
  });
});
