import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/mock-fetch';
import {
  hnRoles,
  rolesInLine,
  searchCity,
  parseHasjobEntry,
  parseHnPost,
  parseWwrItem,
  scrapeBoard,
  workableJobs,
  workableLocations,
} from './boards';

describe('parseHnPost', () => {
  it('parses the standard "Company | Role | Location | Salary | url" header', () => {
    const html =
      'Modash.io | Senior Product Engineer | Remote (Europe) | Full-time | €75k–110k | <a href="https:&#x2F;&#x2F;modash.io&#x2F;careers">https://modash.io</a><p>We help brands…';
    expect(parseHnPost(html)).toEqual({
      employer: 'Modash.io',
      title: 'Senior Product Engineer',
      location: 'Remote (Europe)',
      salary: '€75k–110k',
      url: 'https://modash.io/careers',
    });
  });

  it('picks the segment that looks like a role, not just the second one', () => {
    const r = parseHnPost('Acme | Berlin, Germany | Backend Engineer | ONSITE<p>…');
    expect(r?.title).toBe('Backend Engineer');
    expect(r?.location).toBe('Berlin, Germany');
  });

  it('rejects posts without a pipe-separated header', () => {
    expect(parseHnPost('Just a comment about hiring<p>more')).toBeNull();
  });

  it('names the company before "is hiring"', () => {
    expect(parseHnPost('*Thinkwell Is Hiring: AI Engineers | Remote (US)*<p>…')?.employer).toBe('Thinkwell');
  });
});

// Shapes taken from "Ask HN: Who is hiring? (December 2026)".
describe('rolesInLine / hnRoles', () => {
  it('reads a role from bullets, numbering, prices, links and stacks', () => {
    expect(rolesInLine('- Senior Backend Developer ($149k–$249k CAD): https://hiringloop.net/jobs/x')).toEqual([
      'Senior Backend Developer',
    ]);
    expect(rolesInLine('*1. AI Engineer:* Python, LLMs, Generative AI')).toEqual(['AI Engineer']);
    expect(rolesInLine('++ iOS Engineer [Tech Stack: Swift, SwiftUI]')).toEqual(['iOS Engineer']);
    expect(rolesInLine('Senior Applied Scientist (NLP) | Montreal or Quebec City | Hybrid')).toEqual([
      'Senior Applied Scientist',
    ]);
    expect(
      rolesInLine('* Software Engineer, MLOps - Machine Learning (hybrid, $162,000 - $216,000): https://grnh.se/x'),
    ).toEqual(['Software Engineer, MLOps']);
  });

  it('splits a list of roles, and keeps sentences and requirements out', () => {
    expect(rolesInLine('Roles: Data Scientist, ML Engineer & Business Development Specialist')).toEqual([
      'Data Scientist',
      'ML Engineer',
    ]);
    expect(rolesInLine('- 5+ years as a backend engineer')).toEqual([]);
    expect(rolesInLine('We’re hiring for 4 Senior SWEs, 1 MLE and 1 PM in SF.')).toEqual([]);
    expect(rolesInLine('Head of Engineering')).toEqual([]);
  });

  it('gives each role of a post its own link, and finds the role in a sentence when no line names one', () => {
    const post =
      'Baton | San Francisco, CA (Hybrid) | Full-Time<p>We build tools.<p>* Software Engineer, MLOps: <a href="https:&#x2F;&#x2F;grnh.se&#x2F;770pgzv17us">x</a><p>* Frontend Engineer';
    expect(hnRoles(post)).toEqual([
      { title: 'Software Engineer, MLOps', url: 'https://grnh.se/770pgzv17us' },
      { title: 'Frontend Engineer', url: null },
    ]);
    expect(hnRoles('Shepherd | ONSITE | SF<p>We’re hiring for 4 Senior SWEs, 1 MLE and 1 PM.')).toEqual([
      { title: 'Senior SWE', url: null },
    ]);
    expect(hnRoles('Acme | Remote<p>We sell shoes.', 'Remote')).toEqual([]);
  });
});

// Listings as jobs.workable.com/api/v1/jobs gave them on 2026-12-23, long texts cut short. Three pages, and the
// second one ends between two cities of one role.
describe('Jobs by Workable', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const pages = async () => {
    const { page1, page2, page3 } = (await import('./__fixtures__/workable-jobs.json')).default;
    return {
      page1,
      page2,
      page3,
      answers: {
        ['pageToken=' + page2.nextPageToken]: page3,
        ['pageToken=' + page1.nextPageToken]: page2,
        'jobs.workable.com/api/v1/jobs?location=India&day_range=30': page1,
      },
    };
  };

  it('reads India and the UAE unless told otherwise', () => {
    expect(workableLocations()).toEqual(['India', 'United Arab Emirates']);
    vi.stubEnv('RADAR_WORKABLE_LOCATIONS', 'India | Singapore');
    expect(workableLocations()).toEqual(['India', 'Singapore']);
  });

  it('reads every page, makes one job of a role posted once per city, and leaves out closed and non-tech ones', async () => {
    vi.stubEnv('RADAR_WORKABLE_LOCATIONS', 'India');
    const fetch = mockFetch((await pages()).answers);
    const jobs = await scrapeBoard('workablejobs');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(jobs.map((j) => j.employer + ': ' + j.title).sort()).toEqual([
      'JoVE: AI Engineer',
      'Purple Rock IT Solutions: Managed IT Support Engineer (L2) - MSP',
      'SAP Fioneer: Presales Solution Engineer',
    ]);

    // Three listings within a second (Delhi, Bengaluru, India) are one job, under the one posted first.
    const jove = jobs.find((j) => j.employer === 'JoVE')!;
    expect(jove).toMatchObject({
      external_id: '502f8e25-2932-4546-9d7e-29207298c741',
      location: 'Remote (Bengaluru, Karnataka, India · Delhi, India · India)',
      work_type: 'remote',
      apply_url: 'https://jobs.workable.com/view/aUifyc2DaBXnXBvVjado4c/remote-ai-engineer-in-india-at-jove',
      posted_at: '2026-12-07T09:41:53.085Z',
    });
    // The years asked for stand in the requirements, so they are in the text and in the EXP chip.
    expect(jove.description).toMatch(
      /^JoVE is a US based company[\s\S]*\n\nRequirements\n[\s\S]*3\+ years[\s\S]*\n\nBenefits\n/,
    );
    expect(jove.experience_required).toBe('3-5');

    expect(jobs.find((j) => j.employer === 'SAP Fioneer')).toMatchObject({
      location: 'Bengaluru, Karnataka, India',
      work_type: 'hybrid',
      department: 'Banking',
    });
    expect(jobs.find((j) => j.employer === 'Purple Rock IT Solutions')).toMatchObject({
      location: 'Dubai, Dubai, United Arab Emirates',
      work_type: 'in-office',
    });
  });

  it("gives the same job whatever order the board lists a role's cities in", async () => {
    const { page1, page2, page3 } = await pages();
    const listings = [...page1.jobs, ...page2.jobs, ...page3.jobs];
    const jove = (all: unknown[]) => workableJobs(all).find((j) => j.employer === 'JoVE');
    expect(jove([...listings].reverse())).toEqual(jove(listings));
  });

  it('names every place of a role, however many: the city match reads the location', () => {
    const cities = ['Pune', 'Mumbai', 'Hyderabad', 'Delhi', 'Chennai', 'Bengaluru', 'Ahmedabad'];
    const listings = cities.map((city, i) => ({
      id: 'id-' + i,
      url: 'https://jobs.workable.com/view/' + i,
      title: 'Backend Engineer',
      state: 'published',
      workplace: 'on_site',
      description: 'One role, seven cities.',
      created: '2026-12-20T10:00:00.000Z',
      company: { id: 'c1', title: 'Acme' },
      locations: [city + ', India'],
    }));
    const [job, ...rest] = workableJobs(listings);
    expect(rest).toEqual([]);
    expect(job.location).toBe(
      [...cities]
        .sort()
        .map((c) => c + ', India')
        .join(' · '),
    );
    expect(job.location).toContain('Pune, India');
  });

  it("gives nothing when a page fails: two of a role's three cities would be another job", async () => {
    vi.stubEnv('RADAR_WORKABLE_LOCATIONS', 'India');
    const { answers, page2 } = await pages();
    mockFetch({ ...answers, ['pageToken=' + page2.nextPageToken]: new Response('no', { status: 404 }) });
    await expect(scrapeBoard('workablejobs')).rejects.toThrow(/HTTP 404/);
  });

  it('gives nothing when the read does not fit in its time', async () => {
    vi.stubEnv('RADAR_WORKABLE_LOCATIONS', 'India');
    mockFetch((await pages()).answers);
    vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValue(141_000);
    await expect(scrapeBoard('workablejobs')).rejects.toThrow(/India did not fit in one read/);
  });
});

describe('keyed job APIs', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('skip Jooble, JSearch and Google Jobs without calling out when their keys are missing', async () => {
    vi.stubEnv('JOOBLE_API_KEY', '');
    vi.stubEnv('RAPIDAPI_KEY', '');
    vi.stubEnv('JSEARCH_API_KEY', '');
    vi.stubEnv('SERPER_API_KEY', '');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const fetch = mockFetch({});
    expect(await scrapeBoard('jooble')).toEqual([]);
    expect(await scrapeBoard('jsearch')).toEqual([]);
    expect(await scrapeBoard('googlejobs')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('maps 4 Day Week: one job per id across its searches, linked to its page there', async () => {
    const job = {
      id: 'a1',
      title: 'Backend Engineer',
      description: '## **About**\nGo and Postgres',
      url: 'https://4dayweek.io/job/a1',
      category: 'engineering',
      work_arrangement: 'remote',
      locations: [{ city: 'Pune', country: 'India' }],
      posted_at: '2026-11-01T00:00:00Z',
      company: { name: 'Acme' },
    };
    mockFetch({ '4dayweek.io/api/v2/jobs': { data: [job], has_more: false } });
    const jobs = await scrapeBoard('fourdayweek');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      external_id: 'a1',
      location: 'Remote (Pune, India)',
      apply_url: 'https://4dayweek.io/job/a1',
      employer: 'Acme',
      work_type: 'remote',
    });
    expect(jobs[0].description).toBe('About\nGo and Postgres');
  });

  it('maps Jobicy to remote jobs that link to the canonical Jobicy URL', async () => {
    vi.stubEnv('RADAR_JOBICY_INDUSTRIES', 'engineering');
    mockFetch({
      'jobicy.com/api/v2/remote-jobs': {
        jobs: [
          {
            id: 7,
            url: 'https://jobicy.com/jobs/7-ml-engineer',
            jobTitle: 'ML Engineer',
            companyName: 'Acme',
            jobGeo: 'EMEA,  APAC',
            jobDescription: '<p>PyTorch</p>',
            pubDate: '2026-09-25T00:00:00+00:00',
          },
        ],
      },
    });
    const [job] = await scrapeBoard('jobicy');
    expect(job).toMatchObject({
      external_id: '7',
      apply_url: 'https://jobicy.com/jobs/7-ml-engineer',
      location: 'Remote (EMEA, APAC)',
      work_type: 'remote',
      employer: 'Acme',
    });
  });
});

describe('parseWwrItem', () => {
  it('splits "Company: Role", keeps the region and turns the escaped HTML into text', () => {
    const item = parseWwrItem(
      '<item><title>Samsara: Staff Software Engineer: Platform</title><region>Anywhere in the World</region>' +
        '<description>&lt;p&gt;Build &lt;strong&gt;fleet&lt;/strong&gt; APIs&lt;/p&gt;</description>' +
        '<pubDate>Wed, 30 Sep 2026 10:00:00 +0000</pubDate><guid>https://weworkremotely.com/remote-jobs/samsara-1</guid>' +
        '<link>https://weworkremotely.com/remote-jobs/samsara-1</link></item>',
    );
    expect(item).toMatchObject({
      employer: 'Samsara',
      title: 'Staff Software Engineer: Platform',
      region: 'Anywhere in the World',
      description: 'Build fleet APIs',
      link: 'https://weworkremotely.com/remote-jobs/samsara-1',
    });
    expect(new Date(Date.parse(item.posted)).toISOString()).toBe('2026-09-30T10:00:00.000Z');
  });
});

describe('searchCity', () => {
  it('maps Gurugram to Gurgaon for job search geography', () => {
    expect(searchCity('Gurugram')).toBe('Gurgaon');
    expect(searchCity('gurugram')).toBe('Gurgaon');
    expect(searchCity('gurgaon')).toBe('Gurgaon');
  });

  it('maps Bengaluru to Bangalore', () => {
    expect(searchCity('Bengaluru')).toBe('Bangalore');
    expect(searchCity('banglore')).toBe('Bangalore');
  });

  it('maps SAS Nagar to Mohali', () => {
    expect(searchCity('SAS Nagar')).toBe('Mohali');
  });

  it('keeps other cities intact', () => {
    expect(searchCity('Mohali')).toBe('Mohali');
    expect(searchCity('Chandigarh')).toBe('Chandigarh');
    expect(searchCity('Noida')).toBe('Noida');
  });
});

describe('parseHasjobEntry', () => {
  it('parses Atom XML entry with title, company, location and application link', () => {
    const entry = `<entry>
      <title type="text">Senior Python Developer</title>
      <id>https://hasjob.co/acme.ai/xyz123</id>
      <link href="https://hasjob.co/acme.ai/xyz123"/>
      <published>2026-10-04T10:00:00Z</published>
      <location>Mohali, Punjab</location>
      <content type="html">&lt;p&gt;&lt;strong&gt;&lt;a href="https://acme.ai"&gt;Acme AI Labs&lt;/a&gt;&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;Build LLM agent systems with FastAPI.&lt;/p&gt;</content>
    </entry>`;
    const parsed = parseHasjobEntry(entry);
    expect(parsed).toMatchObject({
      title: 'Senior Python Developer',
      employer: 'Acme AI Labs',
      location: 'Mohali, Punjab',
      link: 'https://hasjob.co/acme.ai/xyz123',
    });
    expect(parsed.description).toContain('Build LLM agent systems with FastAPI.');
  });
});

describe('hnRoles cleanup', () => {
  it('splits "A + B", trims a dangling dash and skips an uncapitalised word', () => {
    expect(rolesInLine('Senior Software Developer + Principal Developer')).toEqual([
      'Senior Software Developer',
      'Principal Developer',
    ]);
    expect(rolesInLine('Backend Engineer, Cloud -')).toEqual(['Backend Engineer, Cloud']);
    expect(rolesInLine('engineer')).toEqual([]);
    expect(parseHnPost('Artificial Analysis | Full Stack Engineer, ML Engineer | Remote<p>…')?.location).toBe('Remote');
  });
});
