import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/mock-fetch';
import {
  scrapeAshby,
  scrapeCompany,
  scrapeGreenhouse,
  scrapeLever,
  scrapePersonio,
  scrapeTeamtailor,
} from './adapters';

// The wall in front of a host from outside has its own tests (net/public.test.ts); here it is a plain fetch.
vi.mock('@/lib/net/public', () => ({ publicFetch: (url: string, init: RequestInit) => fetch(url, init) }));
afterEach(() => vi.unstubAllGlobals());

describe('SmartRecruiters', () => {
  const posting = (id: string, name: string, city: string) => ({
    id,
    name,
    releasedDate: '2026-12-20T08:00:00.000Z',
    location: { city, country: 'ae', fullLocation: city + ', United Arab Emirates' },
    department: { label: 'Tech' },
  });
  const detail = {
    postingUrl: 'https://jobs.smartrecruiters.com/DeliveryHero/744000101-software-engineer-ii-backend',
    jobAd: { sections: { jobDescription: { text: '<p>Go and Kubernetes, 2+ years</p>' } } },
  };

  it('reads one country of a board when the board names it, with links to the board itself', async () => {
    const fetch = mockFetch({
      '/companies/DeliveryHero/postings/744000101': detail,
      '/companies/DeliveryHero/postings?limit=100&offset=0&country=ae': {
        totalFound: 2,
        content: [
          posting('744000101', 'Software Engineer II - Backend', 'Dubai'),
          posting('744000102', 'Rider Captain', 'Dubai'),
        ],
      },
    });
    const jobs = await scrapeCompany('smartrecruiters', 'DeliveryHero?country=ae');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      external_id: '744000101',
      title: 'Software Engineer II - Backend',
      location: 'Dubai, United Arab Emirates',
      apply_url: detail.postingUrl,
      description: 'Go and Kubernetes, 2+ years',
    });
    expect(fetch.mock.calls.map((c) => String(c[0]).replace('https://api.smartrecruiters.com/v1', ''))).toEqual([
      '/companies/DeliveryHero/postings?limit=100&offset=0&country=ae',
      '/companies/DeliveryHero/postings/744000101',
    ]);
  });

  it('reads the whole board as before when the board names no country', async () => {
    const fetch = mockFetch({
      '/companies/Masdar/postings?limit=100&offset=0': { totalFound: 0, content: [] },
    });
    expect(await scrapeCompany('smartrecruiters', 'Masdar')).toEqual([]);
    expect(String(fetch.mock.calls[0][0])).toBe(
      'https://api.smartrecruiters.com/v1/companies/Masdar/postings?limit=100&offset=0',
    );
  });
});

describe('scrapeGreenhouse', () => {
  it('drops the word a board writes in the empty parts of a place', async () => {
    const job = (id: number, name: string) => ({
      id,
      title: 'Gameplay Programmer',
      absolute_url: 'https://x/' + id,
      location: { name },
    });
    mockFetch({
      'boards-api.greenhouse.io/v1/boards/epicgames/jobs': {
        jobs: [job(1, 'BLANK,BLANK,Multiple Locations'), job(2, 'Cary,North Carolina,United States')],
      },
    });
    expect((await scrapeGreenhouse('epicgames')).map((j) => j.location)).toEqual([
      'Multiple Locations',
      'Cary,North Carolina,United States',
    ]);
  });

  it('maps fields and decodes content', async () => {
    mockFetch({
      'boards-api.greenhouse.io/v1/boards/acme/jobs': {
        jobs: [
          {
            id: 42,
            title: 'Backend Engineer',
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/42',
            location: { name: 'Bengaluru, India' },
            departments: [{ name: 'Engineering' }],
            content: '&lt;p&gt;Python &amp;amp; Postgres, 2+ years&lt;/p&gt;',
            updated_at: '2026-09-01T00:00:00Z',
          },
        ],
      },
    });
    const [job] = await scrapeGreenhouse('acme');
    expect(job).toMatchObject({
      external_id: '42',
      title: 'Backend Engineer',
      location: 'Bengaluru, India',
      department: 'Engineering',
      description: 'Python & Postgres, 2+ years',
      experience_required: '1-3',
      employer: null,
    });
    expect(job.skills).toEqual(expect.arrayContaining(['python', 'postgresql']));
  });
});

describe('scrapeLever', () => {
  it('uses the EU host for eu: slugs and maps workplace type', async () => {
    const fetch = mockFetch({
      'api.eu.lever.co/v0/postings/acme': [
        {
          id: 'abc',
          text: 'Frontend Developer',
          hostedUrl: 'https://jobs.eu.lever.co/acme/abc',
          categories: { location: 'Berlin', team: 'Web' },
          workplaceType: 'hybrid',
          descriptionPlain: 'React',
          createdAt: 1_700_000_000_000,
        },
      ],
    });
    const [job] = await scrapeLever('eu:acme');
    expect(String(fetch.mock.calls[0][0])).toContain('api.eu.lever.co');
    expect(job).toMatchObject({
      external_id: 'abc',
      work_type: 'hybrid',
      department: 'Web',
      posted_at: '2023-11-14T22:13:20.000Z',
    });
  });
});

describe('scrapeAshby', () => {
  it('drops unlisted jobs and parses compensation', async () => {
    mockFetch({
      'api.ashbyhq.com/posting-api/job-board/acme': {
        jobs: [
          {
            id: '1',
            title: 'ML Engineer',
            jobUrl: 'u1',
            location: 'Remote',
            isRemote: true,
            descriptionPlain: 'PyTorch',
            compensation: { compensationTierSummary: '$150K – $200K' },
          },
          { id: '2', title: 'Hidden Engineer', jobUrl: 'u2', isListed: false },
        ],
      },
    });
    const jobs = await scrapeAshby('acme');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      work_type: 'remote',
      salary_min: 150000,
      salary_max: 200000,
      salary_currency: 'USD',
    });
  });
});

describe('scrapePersonio', () => {
  it('reads a company whose page is on personio.com', async () => {
    mockFetch({
      'globex.jobs.personio.com/xml': `<?xml version="1.0"?><workzag-jobs><position><id>9</id><name>Backend Engineer</name><office>Lisbon</office>
        <createdAt>2026-12-01T10:00:00+00:00</createdAt></position></workzag-jobs>`,
    });
    const [job] = await scrapePersonio('globex');
    expect(job).toMatchObject({ external_id: '9', apply_url: 'https://globex.jobs.personio.com/job/9' });
  });
  it('parses the XML feed', async () => {
    mockFetch({
      'acme.jobs.personio.de/xml': `<?xml version="1.0"?><workzag-jobs><position><id>7</id><name>Data Engineer</name><office>Munich</office>
        <department>Tech</department><jobDescriptions><jobDescription><name>Tasks</name><value><![CDATA[<p>Spark &amp; Airflow</p>]]></value></jobDescription></jobDescriptions>
        <createdAt>2026-08-01T10:00:00+00:00</createdAt></position></workzag-jobs>`,
    });
    const [job] = await scrapePersonio('acme');
    expect(job).toMatchObject({
      external_id: '7',
      title: 'Data Engineer',
      location: 'Munich',
      apply_url: 'https://acme.jobs.personio.de/job/7',
    });
    expect(job.skills).toEqual(expect.arrayContaining(['spark', 'airflow']));
  });
});

describe('scrapeCompany', () => {
  it('filters out non-tech titles and jobs missing required fields', async () => {
    mockFetch({
      'boards-api.greenhouse.io/v1/boards/acme/jobs': {
        jobs: [
          { id: 1, title: 'Software Engineer', absolute_url: 'u', location: { name: 'Pune' }, content: '' },
          { id: 2, title: 'Account Executive', absolute_url: 'u', location: { name: 'Pune' }, content: '' },
          { id: 3, title: 'Data Engineer', absolute_url: '', location: { name: 'Pune' }, content: '' },
        ],
      },
    });
    const jobs = await scrapeCompany('greenhouse', 'acme');
    expect(jobs.map((j) => j.title)).toEqual(['Software Engineer']);
  });

  it('rejects unknown providers and ignores custom', async () => {
    await expect(scrapeCompany('nope', 'x')).rejects.toThrow('No adapter');
    await expect(scrapeCompany(null, null)).resolves.toEqual([]);
  });
});

describe('scrapeTeamtailor', () => {
  it('reads the public JSON feed of a custom-domain career site', async () => {
    mockFetch({
      'careers.neat.no/jobs.json': {
        items: [
          {
            id: 'd1743d02',
            title: 'Senior Backend Engineer',
            url: 'https://careers.neat.no/jobs/8452054-senior-backend-engineer',
            date_published: '2026-09-25T01:41:55+02:00',
            content_html: '<p>Build APIs in <strong>TypeScript</strong> and Postgres.</p>',
            _jobposting: {
              identifier: { value: 8452054 },
              jobLocation: [
                { address: { addressLocality: 'London' } },
                { address: { addressLocality: 'United Kingdom ' } },
                { address: { addressLocality: 'London' } },
              ],
            },
          },
        ],
      },
    });
    const [job] = await scrapeTeamtailor('careers.neat.no');
    expect(job).toMatchObject({
      external_id: '8452054',
      title: 'Senior Backend Engineer',
      location: 'London / United Kingdom',
      apply_url: 'https://careers.neat.no/jobs/8452054-senior-backend-engineer',
      description: 'Build APIs in TypeScript and Postgres.',
      posted_at: '2026-09-24T23:41:55.000Z',
    });
    expect(job.skills).toEqual(expect.arrayContaining(['typescript', 'postgresql']));
  });
});

describe('an AI company board (ai_feeds)', () => {
  // A trimmed Ashby answer in the shape the posting API returns, with the titles AI labs use.
  it('keeps Member of Technical Staff and research roles, and still drops the ones RADAR never lists', async () => {
    mockFetch({
      'api.ashbyhq.com/posting-api/job-board/openai': {
        jobs: [
          {
            id: 'a',
            title: 'Member of Technical Staff, Inference',
            jobUrl: 'https://jobs.ashbyhq.com/openai/a',
            location: 'San Francisco',
            descriptionPlain: 'CUDA, Python',
          },
          {
            id: 'b',
            title: 'Research Engineer, Post-Training',
            jobUrl: 'https://jobs.ashbyhq.com/openai/b',
            location: 'London',
            descriptionPlain: 'RL',
          },
          {
            id: 'c',
            title: 'Account Executive, Enterprise',
            jobUrl: 'https://jobs.ashbyhq.com/openai/c',
            location: 'Remote',
            descriptionPlain: 'Sales',
          },
        ],
      },
    });
    const jobs = await scrapeCompany('ashby', 'openai');
    expect(jobs.map((j) => j.title)).toEqual([
      'Member of Technical Staff, Inference',
      'Research Engineer, Post-Training',
    ]);
  });
});

// Recorded 2026-12-21 from pennanttech.keka.com and dbx.darwinbox.in (trimmed), read with RADAR's own robot.
describe('India ATS boards (more_sources)', () => {
  it('reads a Keka board from its careers API', async () => {
    const fixture = (await import('./__fixtures__/keka.json')).default;
    const fetch = mockFetch({ 'pennanttech.keka.com/careers/api/jobs/default/active': fixture });
    const jobs = await scrapeCompany('keka', 'pennanttech');
    expect(String(fetch.mock.calls[0][0])).toBe('https://pennanttech.keka.com/careers/api/jobs/default/active');
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs[0].apply_url).toMatch(/^https:\/\/pennanttech\.keka\.com\/careers\/jobdetails\/\d+$/);
    expect(jobs[0].location).toContain('Hyderabad');
  });

  it('reads the years a Keka or Darwinbox board gives in a field of its own, and leaves the JD as it is', async () => {
    const keka = (await import('./__fixtures__/keka.json')).default;
    const board = async (experience: unknown, description = '<p>Build APIs.</p>') => {
      const job = { ...keka[0], title: 'Engineer', experience, description };
      mockFetch({ 'acme.keka.com/careers/api/jobs/default/active': [job] });
      return (await scrapeCompany('keka', 'acme'))[0];
    };
    const k = await board('4 to 6');
    expect(k.experience_required).toBe('3-5');
    // A changed JD counts as a re-post: it would open a job RADAR had seen closed, and cost every other its vector.
    expect(k.description).toBe('Build APIs.');
    expect((await board('7 -12 Years')).experience_required).toBe('5+');
    expect((await board(null, '<p>1+ years of Go</p>')).experience_required).toBe('0-1');
    expect((await board('NA', '<p>2+ years of Go</p>')).experience_required).toBe('1-3');
    const darwinbox = (await import('./__fixtures__/darwinbox.json')).default;
    // The recorded jobs are sales and product roles, which the title filter leaves out: renamed, so rows come back.
    const data = darwinbox.data.map((j) => ({ ...j, title: 'Data Engineer' }));
    mockFetch({ 'dbx.darwinbox.in/ms/candidateapi/job/alljobs': { ...darwinbox, data } });
    const jobs = await scrapeCompany('darwinbox', 'dbx.darwinbox.in');
    // The database takes five values here: "4 - 7 Years", stored as it came, had every such job refused.
    expect(jobs.map((j) => j.experience_required)).toEqual(['3-5', '3-5', '5+']);
    expect(jobs[0].description).not.toMatch(/^Experience: 4 - 7/);
  });

  it('reads a Darwinbox board page by page', async () => {
    const fixture = (await import('./__fixtures__/darwinbox.json')).default;
    mockFetch({ 'dbx.darwinbox.in/ms/candidateapi/job/alljobs': fixture });
    const jobs = await scrapeCompany('darwinbox', 'dbx.darwinbox.in');
    for (const j of jobs)
      expect(j.apply_url).toMatch(/^https:\/\/dbx\.darwinbox\.in\/ms\/candidatev2\/main\/careers\/jobDetails\//);
  });
});
