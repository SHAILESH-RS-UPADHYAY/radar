import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SIM_CEIL, SIM_FLOOR, computeMatchScore, type MatchInput } from './ai/matcher';
import { filledNote } from './integrations/extension';
import { CATALOG } from './scraper/catalog';
import { SCAN_HOURS, SENDS_ITSELF, VECTOR_DIMS } from './site';

const read = (path: string) => readFileSync(path, 'utf8');

/** What people read about RADAR: every page and component, the README, its pictures' script, the extension's card. */
const PAGES = [
  'README.md',
  'docs/readme/render.mjs',
  'extension/manifest.json',
  ...['src/app', 'src/components'].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => `${dir}/${f.replaceAll('\\', '/')}`),
  ),
];
let texts: [string, string][];
beforeAll(() => {
  texts = PAGES.map((f) => [f, read(f)]);
}, 30_000); // every page's file, which a busy disk makes slow

// The pages said "every 6 hours", "1024-d" and "you always press Submit yourself" for weeks after all three had changed.
describe('what the pages say about RADAR is what the code does', () => {
  it('scans as often as the crontab in the README', () => {
    const hours = read('README.md')
      .match(/^ *30 ([\d,]+) \* \* \* +\/api\/cron$/m)![1]
      .split(',')
      .map(Number);
    expect(hours.map((h, i) => (h - hours.at(i - 1)! + 24) % 24)).toEqual(hours.map(() => SCAN_HOURS));
  });

  it('names the vector size the embedder asks for', () => {
    expect(read('src/lib/ai/embeddings.ts')).toContain(`outputDimensionality: ${VECTOR_DIMS},`);
  });

  it("names the seconds on HACK's clock", () => {
    const seconds = read('extension/fill.js').match(/const FUSE_SECONDS = (\d+);/)![1];
    expect(SENDS_ITSELF).toContain(`after ${seconds} seconds`);
    // A form on which RADAR declared something never goes out by itself, and the texts say so.
    expect(read('extension/fill.js')).toMatch(/const holdWhy = [^;]*declarationHold\(\)/);
    for (const said of [SENDS_ITSELF, filledNote({ filled: 9 }), filledNote({ filled: 9, needs: 2 })])
      expect(said).toMatch(/declaration.*SEND NOW|SEND NOW.*declaration/);
  });

  it('counts the sources in the README', () => {
    expect(read('README.md')).toContain(`finds jobs from ${CATALOG.sources} sources`);
  });

  it.each([
    [
      'that only you press Submit',
      /you (always )?press submit|review and submit|nothing is sent to an employer|final (submit|click)/i,
    ],
    ['the hours of a cycle by hand', /\b\d+H\b|every 6h/],
    ['the old name of C2 · OPS', /battlefield/i],
  ])('says nowhere %s', (_, old) => {
    expect(texts.filter(([, text]) => old.test(text)).map(([f]) => f)).toEqual([]);
  });

  // The page and the README both print the formula. Every line of it is worked out here by the matcher itself.
  it('lists the points the matcher gives and takes', () => {
    const job: MatchInput = {
      ...{ userSkills: [], jobSkills: [], isDreamCompany: false, companyCategory: 'MNC', userIsFresher: false },
      ...{ vectorSimilarity: (SIM_FLOOR + SIM_CEIL) / 2, jobTitle: 'Data Analyst' },
      ...{ userExperienceYears: 3, jobExperience: '1-3' },
    };
    const years = (n: number, jobExperience: string | null, jobTitle = job.jobTitle) => {
      return { userExperienceYears: n, jobExperience, jobTitle };
    };
    const posted = (days: number) => ({ postedAt: new Date(Date.now() - days * 86_400_000).toISOString() });
    const remote = { jobLocation: 'Remote', jobWorkType: 'remote' };
    const rules: [string, Partial<MatchInput>][] = [
      ['+= 10   title contains one of your target roles', { targetRoles: ['Data Analyst'] }],
      ['+=  6   startup', { companyCategory: 'Startup' }],
      ['+3 growth company', { companyCategory: 'Growth' }],
      ['+=  5   in one of your cities', { userCities: ['Pune'], jobLocation: 'Pune, India' }],
      ['+3 remote, and you want remote', { userCities: ['Pune', 'Remote'], ...remote }],
      ['-= 10   remote you did not ask for', { userCities: ['Pune'], ...remote }],
      ['-25 anywhere else', { userCities: ['Pune'], jobLocation: 'Chennai, India' }],
      ['+=  5   posted in the last 4 days', posted(4)],
      ['-5 after 45 days', posted(46)],
      ['-10 after 90', posted(91)],
      ['+=  5   entry-level role and you have 2 years or less', years(2, '0-1')],
      ['+=  6   senior role and you have 5 years or more', years(5, '5+')],
      ['-= 40   asks 5+ years and you have fewer than 4', years(3, '5+')],
      ['-= 25   asks 3-5 years and you have fewer than 2', years(1, '3-5')],
      ['-10 with 2', years(2, '3-5')],
      ['-= 25   a senior title and you have fewer than 3 years', years(2, null, 'Senior Data Analyst')],
      ['-= 40   a staff title and you have fewer than 6 years', years(5, null, 'Staff Data Analyst')],
      ['-= 25   entry-level role and you have 3 or 4 years', years(4, '0-1')],
      ['-40 with 5 or more', years(5, '0-1')],
      ['-= 15   asks 1-3 years and you have 6 or more', years(6, '1-3')],
    ];
    const base = computeMatchScore(job).score;
    const formulas = ['src/app/(site)/protocol/page.tsx', 'README.md'].map(read);
    for (const [line, change] of rules) {
      const [, sign, points] = line.match(/([+-])=? *(\d+)/)!;
      expect([line, computeMatchScore({ ...job, ...change }).score - base]).toEqual([line, Number(sign + points)]);
      expect([line, ...formulas.map((t) => t.includes(line))]).toEqual([line, true, true]);
    }
  });
});
