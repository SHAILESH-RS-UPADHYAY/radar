import { describe, expect, it } from 'vitest';
import { abroadPlace, BROUGHT_BACK, bucket, citizensOnly, MAYBE_NOTE, pushedDown, type Rules } from './filters';

const NOW = Date.parse('2026-12-20T00:00:00Z');
const rules = (over: Partial<Rules> = {}): Rules => ({
  years: 1,
  yearsSet: true,
  maxAgeMs: 14 * 86_400_000,
  now: NOW,
  repeats: () => false,
  offers: new Map(),
  ...over,
});
const match = (job: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  id: 'm1',
  status: 'new',
  auto_saved: false,
  notes: null,
  ...over,
  jobs: {
    id: 'j1',
    title: 'Software Engineer',
    location: 'Bengaluru, India',
    work_type: 'onsite',
    apply_url: 'https://boards.greenhouse.io/acme/jobs/1',
    posted_at: '2026-12-15T00:00:00Z',
    experience_required: null,
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    ...job,
  },
});
const to = (m: ReturnType<typeof match>, r = rules()) => bucket(m, r).to;

describe('which Discovery bucket a job lands in', () => {
  it('keeps India and remote-anywhere jobs in the main feed, as before', () => {
    for (const location of [
      'Bengaluru, India',
      'Remote - India',
      'Remote',
      'Anywhere',
      'Remote (Worldwide)',
      'Global',
      'APAC',
      'Remote, Asia',
    ])
      expect(
        to(match({ location, work_type: /remote|anywhere|global|apac|asia/i.test(location) ? 'remote' : 'onsite' })),
        location,
      ).toBe('main');
  });

  it('keeps a job you brought back from MAYBE in the main feed, with the reason, and holds it to every other rule', () => {
    const berlin = { location: 'Berlin, Germany' };
    const reason = 'On-site in Berlin, Germany, sponsorship not mentioned';
    expect(bucket(match(berlin, { notes: BROUGHT_BACK }), rules())).toEqual({ to: 'main', offer: null, back: reason });
    expect(to(match(berlin, { notes: 'a note of yours' }))).toBe('maybe');
    expect(to(match({ ...berlin, title: 'Sales Manager' }, { notes: BROUGHT_BACK }))).toBe('sales');
    expect(to(match(berlin, { notes: BROUGHT_BACK }), rules({ repeats: () => true }))).toBe('applied');
  });

  it('sends on-site and hybrid jobs abroad to MAYBE with the reason, and hides a remote job for one other country', () => {
    expect(bucket(match({ location: 'Berlin, Germany' }), rules())).toEqual({
      to: 'maybe',
      reason: 'On-site in Berlin, Germany, sponsorship not mentioned',
    });
    expect(bucket(match({ location: 'London, UK', work_type: 'hybrid' }), rules())).toMatchObject({
      reason: 'Hybrid in London, UK, sponsorship not mentioned',
    });
    expect(to(match({ location: 'Remote - United States', work_type: 'remote' }))).toBe('remoteElsewhere');
    expect(to(match({ location: 'Remote', work_type: 'remote' }))).toBe('main');
    expect(to(match({ location: 'Remote - India', work_type: 'remote' }))).toBe('main');
    expect(
      bucket(
        match({ location: 'Remote - United States', work_type: 'remote' }),
        rules({ offers: new Map([['j1', 'visa']]) }),
      ),
    ).toEqual({ to: 'main', offer: 'visa' });
  });

  it('keeps a job abroad in the main feed with its badge when the JD offers a visa or relocation', () => {
    expect(bucket(match({ location: 'Berlin, Germany' }), rules({ offers: new Map([['j1', 'visa']]) }))).toEqual({
      to: 'main',
      offer: 'visa',
    });
    expect(bucket(match({ location: 'Dublin, Ireland' }), rules({ offers: new Map([['j1', 'relocation']]) }))).toEqual({
      to: 'main',
      offer: 'relocation',
    });
  });

  it('hides a match the country check noted, and keeps hiding an auto-saved job abroad from the Vault', () => {
    expect(
      to(
        match(
          { location: 'Remote', work_type: 'remote' },
          { notes: MAYBE_NOTE + 'remote, needs the right to work in the United States' },
        ),
      ),
    ).toBe('remoteElsewhere');
    expect(to(match({ location: 'Berlin, Germany' }, { status: 'saved', auto_saved: true }))).toBe('abroad');
    expect(to(match({ location: 'Berlin, Germany' }, { status: 'saved', auto_saved: false }))).toBe('main');
  });

  it('still hides by the other product rules first', () => {
    expect(to(match({ posted_at: '2026-11-01T00:00:00Z' }))).toBe('ancient');
    expect(to(match({ posted_at: '2026-11-01T00:00:00Z' }), rules({ maxAgeMs: 60 * 86_400_000 }))).toBe('main');
    expect(to(match({ title: 'Account Executive' }))).toBe('sales');
    expect(to(match({ title: 'Software Engineering Intern' }))).toBe('internship');
    expect(to(match({ apply_url: 'https://acme.com/' }))).toBe('notAJobPage');
    expect(to(match({ apply_url: 'https://careers.acme.com/#/positions/42' }))).toBe('main');
    expect(to(match({ title: 'Senior Staff Engineer' }))).toBe('tooSenior');
    expect(to(match(), rules({ repeats: () => true }))).toBe('applied');
    expect(to(match({ title: 'Account Executive', location: 'Berlin, Germany' }, { status: 'applied' }))).toBe('main');
  });
});

describe('Max experience required (Preferences)', () => {
  const max2 = rules({ years: 99, yearsSet: false, maxYears: 2 });
  it('hides what asks for more, and senior titles whatever their JD asks', () => {
    for (const exp of ['3-5', '5+']) expect(to(match({ experience_required: exp }), max2), exp).toBe('overMaxYears');
    for (const exp of ['fresher', '0-1', '1-3', null])
      expect(to(match({ experience_required: exp }), max2)).toBe('main');
    expect(to(match({ title: 'Senior Engineer', experience_required: '1-3' }), max2)).toBe('overMaxYears');
    expect(to(match({ title: 'Founding Engineer' }), max2)).toBe('main');
    expect(to(match({ title: 'Member of Technical Staff' }), max2)).toBe('main');
  });
  it('never hides what you saved or applied to, and hides what RADAR saved by itself', () => {
    const asks5 = { experience_required: '5+' };
    expect(to(match(asks5, { status: 'saved' }), max2)).toBe('main');
    expect(to(match(asks5, { status: 'applied' }), max2)).toBe('main');
    expect(to(match(asks5, { status: 'saved', auto_saved: true }), max2)).toBe('overMaxYears');
  });
  it('switched off, hides nothing', () => {
    const off = rules({ years: 99, yearsSet: false, maxYears: null });
    expect(to(match({ experience_required: '5+' }), off)).toBe('main');
    expect(to(match({ title: 'Senior Engineer', experience_required: '1-3' }), off)).toBe('main');
  });
  it('leaves a job your own years already rule out under its old count', () => {
    expect(to(match({ experience_required: '5+' }), rules({ years: 1, maxYears: 2 }))).toBe('tooSenior');
  });
});

describe('abroadPlace', () => {
  it('reads remote locations with slashes and parentheses', () => {
    expect(abroadPlace('Remote / Canada', 'remote')).toEqual({ remote: true, place: 'Canada' });
    expect(abroadPlace('Remote (India)', 'remote')).toBeNull();
  });
});

describe('jobs only a US citizen or a cleared person can take (Spear AI, 2026-12-21)', () => {
  it('reads the requirement in the JD, and not the lines that only mention the words', () => {
    for (const jd of [
      'Applicants must be a U.S. citizen.',
      'US citizenship is required for this role.',
      'This position requires US citizenship due to government contracts.',
      'Must hold an active Secret clearance.',
      'Active TS/SCI with polygraph.',
      'Ability to obtain a Top Secret clearance.',
      'Security clearance required.',
      'US citizens only.',
    ])
      expect(citizensOnly(jd), jd).toBe(true);
    for (const jd of [
      'We hire without regard to race, religion, national origin, citizenship or veteran status.',
      'No security clearance required.',
      'You will keep customer secrets safe and manage secret rotation in Vault.',
      'Work authorization in the US is needed; we sponsor visas.',
    ])
      expect(citizensOnly(jd), jd).toBe(false);
  });
  it('hides such a job from Discovery, GHOST and MAYBE, but keeps one you saved yourself', () => {
    const us = { location: 'Arlington, VA, United States' };
    const barred = new Set(['j1']);
    expect(to(match(us), rules({ barred }))).toBe('citizensOnly');
    // Even when its JD offers a visa line somewhere.
    expect(to(match(us), rules({ barred, offers: new Map([['j1', 'visa']]) }))).toBe('citizensOnly');
    expect(to(match(us, { status: 'saved' }), rules({ barred }))).toBe('main');
    expect(to(match(us), rules())).toBe('maybe');
  });
});

describe('pushedDown', () => {
  it('reads a refusal to sponsor, and a demand for the right to work', () => {
    for (const jd of [
      'We are unable to sponsor visas for this role.',
      'Please note we do not offer visa sponsorship.',
      'Applicants must be authorised to work in the UK.',
      'You must already have the right to work in Germany.',
      'Candidates need an existing right to work in Ireland.',
      'This position is open without sponsorship only.',
      'EU citizens only.',
    ])
      expect(pushedDown(jd), jd).toBe('says no sponsorship');
  });

  it('says nothing for an offer, a question or a JD that does not mention it', () => {
    for (const jd of [
      'Visa sponsorship is available for the right candidate.',
      'Can you work in the UK without sponsorship?',
      'We build search for lawyers. Python, TypeScript, Postgres.',
      'You will not be alone: a mentor works with you. Our sponsors include two funds.',
    ])
      expect(pushedDown(jd), jd).toBeNull();
  });

  it('names a required language that is not spoken, and lets English and a spoken one pass', () => {
    expect(pushedDown('Fluent German is required for this role.')).toBe('asks for German');
    expect(pushedDown('Native French speaker. Dutch is a must.')).toBe('asks for French and Dutch');
    expect(pushedDown('We sell to the German market. Fluent English.')).toBeNull();
    expect(pushedDown('Fluent German is required.', '', ['english', 'german'])).toBeNull();
  });
});

describe('pushedDown, the years asked', () => {
  it('names a range that ends above four years, and lets a lower one and an open one pass', () => {
    expect(pushedDown('You have 3-6 years of experience in backend work.', 'Software Engineer')).toMatch(
      /^asks for 3.6 yrs$/,
    );
    expect(pushedDown('You have 1-3 years of experience in backend work.', 'Software Engineer')).toBeNull();
    expect(pushedDown('You have 2-4 years of experience in backend work.', 'Software Engineer')).toBeNull();
    expect(pushedDown('You have 2+ years of experience in backend work.', 'Software Engineer')).toBeNull();
    expect(pushedDown('We build search for lawyers.', 'Software Engineer')).toBeNull();
  });
  it('lets the range end three years above your own', () => {
    const jd = 'You have 5-10 years of experience in backend work.';
    expect(pushedDown(jd, 'Software Engineer', ['english'], 1)).toMatch(/^asks for 5.10 yrs$/);
    expect(pushedDown(jd, 'Software Engineer', ['english'], 9)).toBeNull();
    expect(pushedDown('You have 8-14 years of experience.', 'Software Engineer', ['english'], 9)).toMatch(/^asks for/);
    // Years unknown (99): nothing is pushed down for them.
    expect(pushedDown(jd, 'Software Engineer', ['english'], 99)).toBeNull();
  });
});

describe('a job abroad that its JD pushes down', () => {
  const berlin = match({ location: 'Berlin, Germany' });
  it('stays in MAYBE, at the bottom, with what the JD says as the reason', () => {
    expect(bucket(berlin, rules({ down: new Map([['j1', 'says no sponsorship']]) }))).toEqual({
      to: 'maybe',
      reason: 'On-site in Berlin, Germany, says no sponsorship',
      low: true,
    });
  });

  it('leaves the feed even with a visa on offer when it asks for a language', () => {
    const r = rules({ offers: new Map([['j1', 'visa']]), down: new Map([['j1', 'asks for German']]) });
    expect(bucket(berlin, r)).toMatchObject({ to: 'maybe', reason: 'On-site in Berlin, Germany, asks for German' });
  });

  it('puts a job abroad in the main feed when you picked its place yourself', () => {
    const picked = ['India', 'USA', 'Europe', 'Remote', 'Worldwide'];
    const berlin = match({ location: 'Berlin, Germany' });
    expect(to(berlin, rules({ picked }))).toBe('main');
    expect(to(match({ location: 'Remote (United States)', work_type: 'remote' }), rules({ picked }))).toBe('main');
    // Not picked: as before.
    expect(to(match({ location: 'Tokyo, Japan' }), rules({ picked: ['India', 'USA'] }))).toBe('maybe');
    expect(to(berlin, rules({ picked: ['India', 'Pune', 'Remote', 'Worldwide'] }))).toBe('maybe');
    expect(to(berlin, rules({ picked: [] }))).toBe('maybe');
    // A reason still pushes it down.
    expect(bucket(berlin, rules({ picked, down: new Map([['j1', 'asks for German']]) }))).toMatchObject({
      to: 'maybe',
      low: true,
    });
  });

  it('reads abroad against the home country of the account', () => {
    const berlin = match({ location: 'Berlin, Germany' });
    const pune = match({ location: 'Pune, India' });
    expect(to(berlin, rules({ home: 'germany' }))).toBe('main');
    expect(to(pune, rules({ home: 'germany' }))).toBe('maybe');
    expect(to(match({ location: 'Remote, EMEA', work_type: 'remote' }), rules({ home: 'germany' }))).toBe('main');
    expect(to(match({ location: 'Remote (APAC)', work_type: 'remote' }), rules({ home: 'germany' }))).toBe(
      'remoteElsewhere',
    );
    expect(to(match({ location: 'Austin, TX' }), rules({ home: 'usa' }))).toBe('main');
    // The floor is in rupees, and the citizenship rule is for people outside the USA.
    const cheap = { salary_min: 300000, salary_max: 400000, salary_currency: 'INR', salary_period: 'year' };
    expect(to(match(cheap))).toBe('belowPayFloor');
    expect(to(match(cheap), rules({ home: 'germany' }))).toBe('maybe');
    const barred = new Set(['j1']);
    expect(to(match({ location: 'Austin, TX' }), rules({ barred }))).toBe('citizensOnly');
    expect(to(match({ location: 'Austin, TX' }), rules({ barred, home: 'usa' }))).toBe('main');
    // No home given: India, as before.
    expect(to(berlin)).toBe('maybe');
    expect(to(pune)).toBe('main');
  });

  it('hides sales titles, except for an account that chose a sales role', () => {
    const sales = match({ title: 'Account Executive' });
    expect(to(sales)).toBe('sales');
    expect(to(sales, rules({ sales: true }))).toBe('main');
  });

  it('never moves a job you saved yourself', () => {
    const saved = match({ location: 'Berlin, Germany' }, { status: 'saved', auto_saved: false });
    expect(bucket(saved, rules({ down: new Map([['j1', 'asks for German']]) }))).toMatchObject({ to: 'main' });
  });
});
