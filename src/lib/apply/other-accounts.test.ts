// Accounts that are not the owner's: a form's answers follow their own country, their own money and their own words.
// The owner's rules (India, lakhs, the floors, the projects) are tested in answers.test.ts and apply.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnKey } from '@/lib/validate';
import { answerForm, fillFromProfile, kitFacts, NEVER_NAME, type Candidate } from './answers';
import type { FormField } from './form';
import { cityOf, countriesAsked } from './home';

beforeEach(() => {
  vi.stubEnv('RADAR_ADMIN_EMAIL', 'owner@example.com');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const RATES = { USD: 1, EUR: 0.9, GBP: 0.8, INR: 90, CAD: 1.4, AUD: 1.5 };
const person = (country: string, over: Partial<Candidate> = {}): Candidate => ({
  fullName: 'Maya Klein',
  email: 'maya@example.com',
  phone: '',
  city: '',
  linkedin: '',
  github: '',
  portfolio: '',
  website: '',
  currentCompany: '',
  currentTitle: '',
  noticePeriod: '',
  currentCtc: '',
  expectedCtc: '',
  currency: '',
  workAuthorization: '',
  needsSponsorship: '',
  willingToRelocate: '',
  gender: '',
  pronouns: '',
  veteranStatus: '',
  disabilityStatus: '',
  voiceNotes: '',
  experienceYears: 6,
  skills: [],
  targetRoles: [],
  projects: [],
  country,
  ...over,
});
type Job = Parameters<typeof fillFromProfile>[3];
const field = (label: string, type = 'text', options?: string[]): FormField =>
  ({ name: 'q', label, type, required: true, ...(options ? { options } : {}) }) as FormField;
const fill = (label: string, c: Candidate, job: Job = {}, type = 'text', options?: string[], resume = '') =>
  fillFromProfile(field(label, type, options), c, resume, { rates: RATES, ...job });
const value = (...a: Parameters<typeof fill>) => fill(...a)?.value ?? null;
const YN = ['Yes', 'No'];
/** An employer the owner never names: on any other account it is a name like all others. */
const NAMED = /\((\w+)/.exec(NEVER_NAME.source)![1].toUpperCase();

/** One form through answerForm, with a model that answers `reply`. What it was told and asked comes back too. */
const run = async (
  fields: FormField[],
  c: Candidate,
  { reply = 'The model wrote this answer for the box.' as string | string[], resume = '', job = {} as object } = {},
) => {
  const seen = { system: '', user: '', asked: [] as string[] };
  const complete = (async (system: string, user: string) => {
    if (system.startsWith('You review')) return { text: '{"reviews":[]}', model: 'test' };
    if (!system.startsWith('You fill in one job application')) return { text: '{"answers":[]}', model: 'test' };
    seen.system = system;
    seen.user = user;
    seen.asked = (JSON.parse(user.split('<questions>\n')[1].split('\n</questions>')[0]) as FormField[]).map(
      (f) => f.name,
    );
    return { text: JSON.stringify({ answers: seen.asked.map((name) => ({ name, value: reply })) }), model: 'test' };
  }) as never;
  const result = await answerForm(
    fields.map((f, i) => ({ ...f, name: 'q' + i })),
    c,
    {
      job: { title: 'Nurse', company: 'Acme', location: 'Remote', description: '', ...job },
      resumeText: resume,
      tailoredText: null,
      deadline: Date.now() + 200_000,
      complete,
    },
  );
  return { ...result, seen };
};

describe('sponsorship', () => {
  const Q = 'Will you now or in the future require sponsorship?';
  const need = (country: string, kit: '' | 'yes' | 'no', location: string | null, q = Q) =>
    value(q, person(country, { needsSponsorship: kit }), { location }, 'select', YN);
  it('at home it is what you said, and abroad it is yes', () => {
    expect(need('USA', 'no', 'Austin, TX')).toBe('No');
    expect(need('USA', 'yes', 'Austin, TX')).toBe('Yes');
    expect(need('USA', 'no', 'Berlin, Germany')).toBe('Yes');
    expect(need('United Kingdom', 'no', 'London')).toBe('No');
    expect(need('UAE', 'yes', 'Dubai')).toBe('Yes');
    expect(need('France', 'no', 'Lyon, France')).toBe('No');
    expect(need('France', 'no', 'New York')).toBe('Yes');
    expect(fill(Q, person('USA', { needsSponsorship: 'yes' }), { location: 'Austin, TX' })?.note).not.toMatch(/abroad/);
  });
  it('a second account in India gets the rules India always had', () => {
    expect(need('India', '', 'Pune, India')).toBe('No');
    expect(need('India', 'no', 'London')).toBe('Yes');
    expect(need('India', 'no', 'Remote')).toBe('No');
  });
  it('where the papers of your country may be enough, your own answer counts', () => {
    expect(need('Germany', 'no', 'Paris')).toBe('No');
    expect(need('UK', 'no', 'Dublin, Ireland')).toBe('No');
    expect(need('Australia', 'no', 'Auckland')).toBe('No');
    expect(need('UK', 'no', 'Paris')).toBe('Yes');
  });
  it('a country the question names comes before the place of the job', () => {
    const us = 'Will you require sponsorship to work in the U.S.?';
    expect(need('India', 'no', 'Remote', us)).toBe('Yes');
    expect(need('USA', 'no', 'Remote', us)).toBe('No');
    expect(need('Canada', 'no', 'Remote', 'Do you need sponsorship to work in the US or Canada?')).toBe('No');
  });
  it('knows no country for an account that never said one', () => {
    expect(need('Other', 'no', 'Pune, India')).toBe('No');
    expect(need('Other', '', 'Pune, India')).toBeNull();
  });
  it('with nothing saved it is yours: a taught answer counts, the model is never asked', async () => {
    expect(
      value(Q, person('USA', { learned: { [learnKey(Q)]: 'No' } }), { location: 'Austin, TX' }, 'select', YN),
    ).toBe('No');
    const { fields, seen } = await run(
      [field(Q, 'select', YN), field('What do you like?', 'textarea')],
      person('USA'),
      {
        job: { location: 'Austin, TX' },
      },
    );
    expect(seen.asked).toEqual(['q1']);
    expect(fields[0]).toMatchObject({ value: '', by: 'you' });
    expect(fields[0].note).toBeTruthy();
  });
  it('a visa you hold at home is never made up', () => {
    const details = 'If you need sponsorship, give details and the visa type';
    expect(value(details, person('USA', { needsSponsorship: 'yes' }), { location: 'Austin, TX' })).toBeNull();
    expect(value(details, person('USA'), { location: 'London' })).toBe('From my start date: a UK Skilled Worker visa.');
  });
});

describe('authorised to work', () => {
  const may = (country: string, kit: '' | 'yes' | 'no', q: string, location = 'Remote') =>
    value(q, person(country, { needsSponsorship: kit }), { location }, 'select', YN);
  it('is yes at home, no abroad, and yours when you need a sponsor at home', () => {
    const us = 'Are you legally authorized to work in the United States?';
    expect(may('USA', 'no', us)).toBe('Yes');
    expect(may('USA', 'yes', us)).toBeNull();
    expect(may('USA', '', us)).toBeNull();
    expect(may('India', '', us)).toBe('No');
    expect(may('UK', 'no', 'Do you have the right to work in the UK?')).toBe('Yes');
    expect(may('Kenya', 'no', 'Are you authorized to work in Kenya?')).toBe('Yes');
    const here = 'Are you authorized to work in the country where this job is located?';
    expect(may('USA', 'no', here, 'Austin, TX')).toBe('Yes');
    expect(may('USA', 'no', here, 'Berlin')).toBe('No');
    expect(may('India', '', here, 'Pune')).toBe('Yes');
    expect(may('USA', 'no', here, 'Remote')).toBeNull();
    expect(may('UK', 'no', 'Can you work in the UK without sponsorship, with the right to work?')).toBe('Yes');
  });
  it('needing a permit is the opposite of having one', () => {
    for (const q of [
      'Will you now or in the future require work authorization?',
      'Do you require authorization to work in the country of this job?',
      'Do you need a work permit or other work authorization?',
    ]) {
      expect([q, may('USA', 'no', q, 'Austin, TX')]).toEqual([q, 'No']);
      expect([q, may('USA', 'no', q, 'Berlin')]).toEqual([q, 'Yes']);
      expect([q, may('USA', 'yes', q, 'Austin, TX')]).toEqual([q, null]);
    }
    expect(may('USA', 'no', 'Do you have work authorization for the US?')).toBe('Yes');
    expect(may('USA', 'no', 'Are you eligible to work here without the need for a visa?', 'Austin, TX')).toBe('Yes');
    // Two questions in one: theirs to answer.
    const both = 'Are you authorized to work here, or will you require work authorization?';
    expect(may('USA', 'no', both, 'Austin, TX')).toBeNull();
  });
  it('reads the place of the job before it says anything', () => {
    const q = 'Are you authorized to work in the country where this job is located?';
    expect(may('Israel', 'no', q, 'Tel Aviv, IL')).toBe('Yes');
    expect(may('USA', 'no', q, 'Toronto, ON, CA')).toBe('No');
    expect(may('Germany', 'no', q, 'Dublin, OH')).toBe('No');
    expect(may('Georgia', 'no', q, 'Atlanta, Georgia')).toBe('No');
    expect(may('USA', 'no', q, 'Ontario, CA')).toBeNull();
  });
  it('an answer you taught for that question comes first', () => {
    const q = 'Are you legally authorized to work in the United States?';
    const c = person('India', { learned: { [learnKey(q)]: 'Yes' } });
    expect(value(q, c, { location: 'Austin, TX' }, 'select', YN)).toBe('Yes');
  });
  it('the model does not guess a permit, unless you wrote down which one you have', async () => {
    const q = field('Which work permit do you hold?', 'select', ['Citizen', 'H-1B', 'None']);
    const none = await run([q], person('USA'), { reply: 'Citizen' });
    expect(none.fields[0]).toMatchObject({ value: '', by: 'you' });
    const told = await run([q], person('USA', { workAuthorization: 'US citizen' }), { reply: 'Citizen' });
    expect(told.fields[0]).toMatchObject({ value: 'Citizen', by: 'ai' });
    expect(told.seen.user).toContain('US citizen');
  });
  it('finds the countries a question names', () => {
    for (const [label, want] of [
      ['Are you authorized to work in the United States of America?', ['usa']],
      ['Right to work in the U.K.?', ['uk']],
      ['Can you work in the US or Canada?', ['usa', 'canada']],
      ['ARE YOU ALLOWED TO WORK IN THE US FOR ANY EMPLOYER?', ['usa']],
      ['Can you work in France, Spain or the EU?', ['france', 'spain', 'europe']],
      ['Are you authorized to work in the country you live in?', []],
      ['Are you experienced in Python?', []],
    ] as const)
      expect(countriesAsked(label), label).toEqual(want);
  });
});

describe('facts only the person knows', () => {
  it('their languages, never the owner’s', async () => {
    const q = 'What spoken languages are you fluent in?';
    expect(value(q, person('Germany', { languages: 'English, German' }))).toBe('English and German');
    expect(value(q, person('Germany', { languages: 'English, German, French' }))).toBe('English, German and French');
    expect(value(q, person('Germany'))).toBeNull();
    const { fields } = await run(
      [field('Which languages do you speak fluently?', 'multiselect', ['English', 'German', 'Hindi'])],
      person('Germany', { languages: 'English, German' }),
      { reply: ['English', 'German', 'Hindi'] },
    );
    expect(fields[0].value).toEqual(['English', 'German']);
  });
  it('a non-compete, travel and an earlier contact with the company', async () => {
    const compete = field('Are you subject to a non-compete agreement?', 'select', YN);
    const travel = field('How much travel are you open to?', 'text');
    const before = field('Have you previously worked for us?', 'select', YN);
    const { fields, seen } = await run([compete, travel, before], person('UK'), {
      resume: 'Nurse at Acme, 2020 to 2023',
      reply: 'No',
    });
    expect(fields.map((f) => f.value)).toEqual(['', '', '']);
    expect(seen.asked).toEqual([]);
    // Someone who never worked there may say so.
    expect(value(before.label, person('UK'), { company: 'Acme' }, 'select', YN, 'Nurse at Northwind')).toBe('No');
    const taught = person('UK', { learned: { [learnKey(compete.label)]: 'Yes' } });
    expect(value(compete.label, taught, {}, 'select', YN)).toBe('Yes');
  });
  it('having worked in the US is not having worked for us', async () => {
    const job = { company: 'Northwind' };
    const said = (q: string, resume = 'Nurse at Acme, Boston', company = 'Northwind') =>
      value(q, person('USA'), { company }, 'select', YN, resume);
    for (const q of [
      'Have you previously worked in the US?',
      'Have you previously worked for US companies?',
      'HAVE YOU PREVIOUSLY WORKED IN THE US?',
    ])
      expect([q, said(q)]).toEqual([q, null]);
    expect(said('Have you previously worked for us?')).toBe('No');
    expect(said('HAVE YOU PREVIOUSLY WORKED FOR US?')).toBe('No');
    // A name too short to look for in a resume, and one written without its ending.
    expect(said('Have you previously worked for us?', 'Consultant, EY', 'EY')).toBeNull();
    expect(said('Have you previously worked for us?', 'Nurse at Acme', 'Acme Inc.')).toBeNull();
    const { seen } = await run([field('Have you previously worked at EY?', 'select', YN)], person('USA'), {
      job: { ...job, company: 'EY' } as Job,
      resume: 'Consultant, EY',
      reply: 'No',
    });
    expect(seen.asked).toEqual([]);
  });
  it('their level, from their own years', () => {
    const levels = ['Entry level', 'Mid level', 'Senior level'];
    const level = (experienceYears: number | null) =>
      value('Experience level', person('UK', { experienceYears }), {}, 'select', levels);
    expect([0, 1, 3, 7].map(level)).toEqual(['Entry level', 'Entry level', 'Mid level', 'Senior level']);
    expect(level(null)).toBeNull();
  });
  it('the country they live in, in the words of the form', () => {
    const list = ['Canada', 'India', 'United Kingdom', 'United States of America'];
    expect(value('Country of residence', person('USA'), {}, 'select', list)).toBe('United States of America');
    expect(value('Country', person('UK'), {}, 'select', list)).toBe('United Kingdom');
    expect(value('Country', person('France'))).toBe('France');
    expect(value('Country', person('Other'), {}, 'select', list)).toBeNull();
    expect(value('Location', person('Kenya'))).toBe('Kenya');
    expect(value('City', person('Kenya'))).toBeNull();
  });
  it('a country is no state, and the one they taught comes before the saved one', () => {
    expect(value('State', person('Germany', { city: 'Berlin, Germany' }))).toBeNull();
    expect(value('State', person('USA', { city: 'Austin, TX' }))).toBe('TX');
    expect(value('Country', person('India', { learned: { country: 'Germany' } }))).toBe('Germany');
  });
  it('a citizenship is not read off the resume, in a list of any length', async () => {
    const list = [...Array.from({ length: 80 }, (_, i) => 'Country ' + i), 'Germany', 'Kenya'];
    for (const label of ['Nationality', 'Country of citizenship']) {
      const { fields, seen } = await run([field(label, 'select', list)], person('Germany'), {
        resume: 'Nurse in Germany since 2015',
        reply: 'Germany',
      });
      expect(fields[0], label).toMatchObject({ value: '', by: 'you' });
      expect(seen.asked, label).toEqual([]);
    }
  });
  it('a post in public office is read from their resume, not denied', async () => {
    const q = 'Are you a government or public official, or were you referred by one in this organisation?';
    expect(value(q, person('Kenya', { currentCompany: 'City of Nairobi' }))).toBeNull();
    expect((await run([field(q)], person('Kenya'), { reply: 'Yes, at the City of Nairobi.' })).seen.asked).toEqual([
      'q0',
    ]);
  });
  it('“I live in the hiring region” may be true for someone who does', async () => {
    const yes = 'Yes, I currently reside in the hiring region';
    const q = field('Location status', 'select', [yes, 'No, but I would relocate']);
    const at = async (country: string) =>
      (await run([q], person(country), { reply: yes, job: { location: 'Austin, TX' } })).fields[0].value;
    expect(await at('USA')).toBe(yes);
    expect(await at('India')).toBe('No, but I would relocate');
  });
});

describe('the pay they expect', () => {
  const Q = 'Expected annual salary';
  const pay = (c: Candidate, job: Job = {}, type = 'text', q = Q) => value(q, c, job, type);
  const range = (min: number, max: number, currency: string) => ({ salary: { min, max, currency } });

  it('is their own figure in their own money', () => {
    const us = person('USA', { expectedCtc: '120000' });
    expect(pay(us, { location: 'Austin, TX', description: 'We care.' })).toBe('USD 120k a year; open to discussion');
    expect(pay(us, { location: 'Austin, TX', description: 'We care.' }, 'number')).toBe('120000');
    const uk = person('UK', { expectedCtc: '£60,000' });
    expect(pay(uk, { location: 'London' })).toBe('GBP 60k a year; open to discussion');
    expect(pay(uk, { location: 'Berlin' })).toBe('EUR 68k a year; open to discussion');
    expect(pay(person('France', { expectedCtc: '55k' }), { location: 'Paris' })).toBe(
      'EUR 55k a year; open to discussion',
    );
    const kenya = person('Kenya', { expectedCtc: '2400000', currency: 'KES' });
    expect(pay(kenya, { location: 'Nairobi' })).toBe('KES 2400k a year; open to discussion');
  });
  it('a remote job with no place is paid in their money, never in lakhs', () => {
    const us = person('USA', { expectedCtc: '120000' });
    expect(pay(us, { location: 'Remote' })).toBe('USD 120k a year; open to discussion');
    expect(pay(us, { location: 'Remote', description: 'Teams in the US and India. CTC discussed.' })).toMatch(/^USD/);
    expect(pay(us, { location: 'Remote', description: 'Budget 18 to 24 LPA' })).not.toMatch(/USD/);
  });
  it('takes the middle of the range, and never goes under their own figure', () => {
    const at = { location: 'Austin, TX', ...range(100_000, 140_000, 'USD') };
    expect(pay(person('USA', { expectedCtc: '110000' }), at, 'number')).toBe('120000');
    expect(pay(person('USA', { expectedCtc: '130000' }), at, 'number')).toBe('130000');
    expect(pay(person('USA'), { location: 'Austin, TX', description: 'Pay: $12K a year.' }, 'number')).toBe('12000');
    const toronto = { location: 'Toronto, Canada', description: 'Range $90k to $110k' };
    expect(pay(person('Canada'), toronto)).toBe('CAD 100k a year; open to discussion');
  });
  it('with no figure anywhere it is the market rate in words, and theirs in digits', async () => {
    expect(pay(person('UK'), { location: 'London' })).toBe('Market rate for the role in GBP; open to discussion');
    const { fields, seen } = await run([field(Q, 'number')], person('UK'), {
      reply: '50000',
      job: { location: 'London' },
    });
    expect(fields[0]).toMatchObject({ value: '', by: 'you' });
    expect(seen.asked).toEqual([]);
  });
  it('dirhams a month in Dubai', () => {
    const c = person('UAE', { expectedCtc: '240000' });
    const q = 'Expected monthly salary (AED)';
    expect(pay(c, { location: 'Dubai' }, 'number', q)).toBe('20000');
    expect(pay(c, { location: 'Dubai' }, 'text', q)).toBe('AED 20k a month; open to discussion');
  });
  it('a second account in India has its own figure, and no floor of the owner’s', () => {
    const at = { location: 'Pune, India', description: 'A role in Pune.' };
    expect(pay(person('India', { expectedCtc: '6 LPA' }), at)).toBe('6 LPA (INR 6,00,000 a year)');
    expect(pay(person('India', { expectedCtc: '4,50,000' }), at)).toBe('4.5 LPA (INR 4,50,000 a year)');
    expect(pay(person('India'), at)).toBeNull();
    const posted = { location: 'Pune, India', description: 'Salary 8 to 12 LPA' };
    expect(pay(person('India', { expectedCtc: '6 LPA' }), posted)).toBe('10 LPA (INR 10,00,000 a year)');
    expect(pay(person('India', { expectedCtc: '11' }), posted)).toBe('11 LPA (INR 11,00,000 a year)');
    // Lakhs turned into dollars would name a wage nobody pays there.
    expect(pay(person('India', { expectedCtc: '6 LPA' }), { location: 'Austin, TX' })).toBe(
      'Market rate for the role in USD; open to discussion',
    );
  });
  it('a salary they typed for a company goes out as they typed it', () => {
    const c = person('USA', { learned: { 'expected pay at acme': '95' } });
    expect(pay(c, { location: 'Austin, TX', company: 'Acme' })).toBe('95');
  });
  it('a list of ranges is picked from by the model, which is told the figure, and is theirs without one', async () => {
    const ranges = ['Under €40,000', '€40,000 - €60,000', '€60,000 - €80,000'];
    const list = [field(Q, 'select', ranges), field('Current annual salary', 'select', ranges)];
    const job = { location: 'Berlin' };
    const told = await run(list, person('Germany', { expectedCtc: '65000', currentCtc: '58000' }), {
      reply: '€60,000 - €80,000',
      job,
    });
    expect(told.seen.asked).toEqual(['q0', 'q1']);
    expect(told.seen.user).toMatch(/EXPECTED PAY[^\n]*: EUR 65k a year/);
    expect(told.seen.user).toMatch(/CURRENT PAY: EUR 58,000 a year/);
    expect(told.fields[0]).toMatchObject({ value: '€60,000 - €80,000', by: 'ai' });
    const none = await run(list, person('Germany'), { reply: '€60,000 - €80,000', job });
    expect(none.seen.asked).toEqual([]);
    expect(none.fields.map((f) => f.value)).toEqual(['', '']);
  });
  it('any currency they typed counts, also one RADAR has no country for', () => {
    const c = person('Serbia', { expectedCtc: '2400000', currency: 'RSD' });
    expect(pay(c, { location: 'Belgrade, Serbia' }, 'number')).toBe('2400000');
    expect(pay(c, { location: 'Belgrade, Serbia' })).toMatch(/^RSD 2,?400/);
  });
  it('the salary currency follows', () => {
    const list = ['USD', 'GBP', 'INR'];
    expect(value('Salary currency', person('UK'), { location: 'Remote' }, 'select', list)).toBe('GBP');
    expect(value('Salary currency', person('India'), { location: 'Pune' }, 'select', list)).toBe('INR');
  });
});

describe('the pay they get now', () => {
  const Q = 'Current annual salary';
  it('is their figure, in their money or the one asked for', () => {
    const us = person('USA', { currentCtc: '95000' });
    expect(value(Q, us, { location: 'Austin, TX' })).toBe('USD 95,000 a year');
    expect(value(Q, us, { location: 'Austin, TX' }, 'number')).toBe('95000');
    expect(value('Current salary (monthly)', us, { location: 'Austin, TX' })).toBe('USD 7,917 a month');
    expect(value('Current salary in GBP', us, { location: 'London' })).toBe('76000');
    expect(value(Q, us, { location: 'London' })).toBe('GBP 76,000 a year');
    const india = person('India', { currentCtc: 'INR 4,50,000' });
    expect(value(Q, india, { location: 'Pune' })).toBe('4.5 LPA (INR 4,50,000 a year)');
  });
  it('what is left after tax is theirs, and so is a figure they never saved', async () => {
    const us = person('USA', { currentCtc: '95000' });
    expect(value('Current take home salary per month', us, { location: 'Austin, TX' })).toBeNull();
    const { seen } = await run([field(Q)], person('USA'), { reply: 'USD 90,000 a year' });
    expect(seen.asked).toEqual([]);
  });
  it('a taught figure is not turned into lakhs', async () => {
    const q = field('What is your current base pay?');
    const c = person('USA', { learned: { [learnKey(q.label)]: '95' } });
    expect((await run([q], c, { job: { location: 'Austin, TX' } })).fields[0].value).toBe('95');
  });
  it('and is kept as they typed it', () => {
    expect(kitFacts('What is your current salary?', '120000', 'USD')).toEqual({ current_ctc: '120000' });
    expect(kitFacts('What is your current salary?', 'GBP 60,000', 'USD')).toEqual({});
    expect(kitFacts('Current take home salary per month', '4000', 'USD')).toEqual({});
    expect(kitFacts('What is your notice period?', '2 weeks', 'USD')).toEqual({ notice_period: '2 weeks' });
  });
  it('a new figure in their own currency replaces the old one', () => {
    const q = 'What is your current salary?';
    expect(kitFacts(q, '$85,000', 'USD')).toEqual({ current_ctc: '$85,000' });
    expect(kitFacts(q, '£60,000', 'GBP')).toEqual({ current_ctc: '£60,000' });
    expect(kitFacts('Current salary (EUR)', '65000', 'EUR')).toEqual({ current_ctc: '65000' });
    expect(kitFacts(q, '$85,000', 'EUR')).toEqual({});
    expect(kitFacts('Current salary (USD)', '65000', 'EUR')).toEqual({});
    expect(kitFacts(q, '€65,000', '')).toEqual({});
    const now = person('USA', { currentCtc: '$85,000', learned: { [learnKey(q)]: '$85,000' } });
    expect(value(q, now, { location: 'Austin, TX' })).toBe('USD 85,000 a year');
  });
});

describe('what the model is told and what happens to its words', () => {
  it('nothing about engineers, India or the owner', async () => {
    const c = person('UK', { languages: 'English, Welsh', expectedCtc: '40000' });
    const { seen } = await run([field('Why do you want this job?', 'textarea')], c, { job: { location: 'London' } });
    expect(seen.system).not.toMatch(/engineer|LPA|India|voice, RAG|WebVory/);
    expect(seen.system).not.toMatch(NEVER_NAME);
    expect(seen.system).not.toMatch(/undefined|\$\{/);
    expect(seen.user).toContain('LANGUAGES: English, Welsh');
    expect(seen.user).toContain('BASED IN: United Kingdom');
    expect(seen.user).toMatch(/EXPECTED PAY[^\n]*: GBP 40k a year/);
    const none = await run([field('Why do you want this job?', 'textarea')], person('India'));
    expect(none.seen.user).not.toMatch(/EXPECTED PAY/);
  });
  it('the owner still gets the owner’s own instructions', async () => {
    const owner = person('India', { email: 'owner@example.com' });
    const { seen } = await run([field('Why do you want this job?', 'textarea')], owner);
    expect(seen.system).toMatch(/as a sharp engineer typing their own application/);
    expect(seen.system).toMatch(/WebVory/);
    expect(seen.user).toMatch(/EXPECTED PAY: 10 LPA/);
  });
  it('a sentence of theirs is never replaced by one of the owner’s', async () => {
    const q = field('Tell us about a result you are proud of', 'textarea');
    const reply = [
      `I cut our p95 latency from 900 to 300 ms at the ${NAMED} Foundation by adding a cache.`,
      'AgentHub ran on PostgreSQL there and I looked after it.',
    ].join(' ');
    const resume = `${NAMED} Foundation: cut p95 latency from 900 to 300 ms with a cache. Ran AgentHub on PostgreSQL.`;
    for (const label of [q.label, 'Describe your best work', 'Walk us through one project', 'What went well?']) {
      const { fields } = await run([{ ...q, label }], person('Germany'), { reply, resume });
      expect(fields[0].value, label).toBe(reply);
    }
  });
});

describe('where they live', () => {
  const at = (over: Partial<Parameters<typeof cityOf>[0]> = {}) =>
    cityOf({ learned: {}, places: [], contact: [], resumeText: '', ...over });
  it('is the city they taught, else a city of theirs that their resume opens with', () => {
    expect(at({ learned: { 'what city do you live in': 'Leeds' }, places: ['London'] })).toBe('Leeds');
    expect(at({ learned: { 'where are you currently based': 'Leeds, UK' } })).toBe('Leeds, UK');
    expect(at({ places: ['Dubai', 'Pune'], contact: ['maya@example.com', 'Pune, India'] })).toBe('Pune');
    expect(at({ places: ['Bangalore'], resumeText: 'Maya Klein\nBengaluru | maya@example.com\n' })).toBe('Bangalore');
  });
  it('is never a place they only want to work in', () => {
    expect(at({ places: ['Worldwide', 'USA', 'Dubai'] })).toBe('');
    expect(at({ places: ['USA'], resumeText: 'Austin, USA' })).toBe('');
    expect(at({ learned: { location: 'Remote', 'preferred city': 'Dubai' } })).toBe('');
    expect(at({ places: ['Dubai'], resumeText: 'x '.repeat(600) + 'Dubai' })).toBe('');
  });
});
