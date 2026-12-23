import {
  dropSourceClaim,
  taughtFor,
  dropUnsupportedFigures,
  START_QUESTION,
  teamCredit,
  dropUnaskedStatus,
  dropInventedScene,
  FAR_AWAY,
  gradFits,
  missingTool,
  NEVER_NAME,
  RESIDE_HERE,
  RESIDE_THERE,
} from './answers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetch } from '@/test/mock-fetch';
import {
  applicationFormUrl,
  parseGreenhouseForm,
  parseLeverForm,
  parseWorkableForm,
  readApplicationForm,
} from './form';
import { currencyIn } from './fx';
import {
  abroadPay,
  answerForm,
  fillFromProfile,
  isCoverLetter,
  namedLetter,
  sponsorshipFor,
  tooThin,
  YOUR_CALL,
  TAKE_HOME,
  IF_OTHER,
  neverUsed,
  type Candidate,
} from './answers';
import { fillPacket } from './bridge';

// Shapes copied from live postings (Greenhouse ?questions=true, a Lever apply page), cut down.
const greenhouse = {
  questions: [
    { label: 'First Name', required: true, fields: [{ name: 'first_name', type: 'input_text', values: [] }] },
    { label: 'Email', required: true, fields: [{ name: 'email', type: 'input_text', values: [] }] },
    {
      label: 'Resume/CV',
      required: true,
      fields: [
        { name: 'resume', type: 'input_file', values: [] },
        { name: 'resume_text', type: 'textarea', values: [] },
      ],
    },
    {
      label: 'Will you now or will you in the future require employment visa sponsorship?',
      required: true,
      fields: [
        {
          name: 'question_1',
          type: 'multi_value_single_select',
          values: [
            { label: 'Yes', value: 1 },
            { label: 'No', value: 0 },
          ],
        },
      ],
    },
    { label: 'Why Anthropic?', required: true, fields: [{ name: 'question_2', type: 'textarea', values: [] }] },
  ],
  compliance: [
    {
      questions: [
        {
          label: 'Gender',
          required: false,
          fields: [
            {
              name: 'gender',
              type: 'multi_value_single_select',
              values: [
                { label: 'Decline To Self Identify', value: 3 },
                { label: 'Female', value: 2 },
                { label: 'Male', value: 1 },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const card = (id: string, json: object) =>
  `<input type="hidden" value="${JSON.stringify(json).replace(/"/g, '&quot;')}" name="cards[${id}][baseTemplate]">`;
const lever =
  '<input name="name" required><input name="email" type="email"><input name="resume" type="file">' +
  '<input type="text" name="urls[LinkedIn]">' +
  card('c1', {
    text: 'Work Authorization',
    fields: [
      {
        type: 'multiple-choice',
        text: 'Will you require sponsorship?',
        required: true,
        options: [{ text: 'Yes' }, { text: 'No' }],
      },
      { type: 'textarea', text: 'Why do you want to work at Palantir?', required: false },
    ],
  }) +
  '<textarea name="comments"></textarea>';

// Shapes copied from forms of Jobs by Workable (GET /api/v1/jobs/<id>/form, 2026-12-23), cut down. The address
// value is the place the API guessed for the request.
const workable = [
  {
    name: 'Personal information',
    fields: [
      { id: 'firstname', label: 'First name', required: true, maxLength: 127, type: 'text' },
      { id: 'lastname', label: 'Last name', required: true, maxLength: 127, type: 'text' },
      { id: 'email', label: 'Email', required: true, maxLength: 255, type: 'email' },
      {
        id: 'phone',
        label: 'Phone',
        required: false,
        helper: 'The hiring team may use this number to contact you about this job.',
        maxLength: 255,
        type: 'phone',
      },
      {
        id: 'address',
        label: 'Address',
        required: true,
        helper: 'Include your city, region, and country, so that employers can easily manage your application.',
        type: 'text',
        value: 'Frankfurt, Germany',
        prefilledByLocation: true,
      },
      { id: 'avatar', label: 'Photo', required: false, maxFileSize: 12000000, type: 'file' },
    ],
  },
  {
    name: 'Profile',
    fields: [
      {
        id: 'education',
        label: 'Education',
        required: false,
        type: 'group',
        fields: [{ id: 'school', label: 'School', required: true, maxLength: 255, type: 'text' }],
      },
      { id: 'resume', label: 'Resume', required: true, maxFileSize: 12000000, type: 'file' },
      { id: 'CA_16102', label: 'Salary Expectations', required: false, max: 9999999999999, type: 'number' },
    ],
  },
  {
    name: 'Details',
    fields: [
      { id: 'cover_letter', label: 'Cover letter', required: false, maxLength: 200000, type: 'paragraph' },
      {
        id: 'QA_13016137',
        label:
          '1. Have you designed and built an AI-powered application or workflow that has been used in a production environment?',
        required: true,
        type: 'boolean',
      },
      {
        id: 'QA_13016148',
        label: '12. What is your earliest availability to start if selected?',
        required: true,
        options: [
          { name: '6724432', value: 'Immediately' },
          { name: '6724433', value: 'Within 1 month' },
          { name: '6724434', value: 'More than 1 month' },
        ],
        singleOption: true,
        type: 'dropdown',
      },
      {
        id: 'QA_13013564',
        label: 'Which of the following areas best represent your professional expertise? Select all that apply.',
        required: true,
        options: [
          { name: '6722034', value: 'Tax Specialist' },
          { name: '6722035', value: 'Accounting & Audit Specialist' },
        ],
        singleOption: false,
        type: 'multiple',
      },
      {
        id: 'QA_12955608',
        label:
          'What is your current notice period and how soon would you be available to start if selected for this role?',
        required: true,
        maxLength: 127,
        type: 'text',
      },
    ],
  },
  {
    fields: [
      {
        id: 'privacy_policy',
        omit: false,
        onlyTrueAllowed: true,
        required: true,
        submissionMeta: { policyId: 27960 },
        type: 'boolean',
        url: 'https://example.com/privacy-notice-for-job-applicants/',
      },
    ],
  },
  { accountMetadata: {} },
];

const me: Candidate = {
  fullName: 'Asha Rao',
  email: 'asha@example.com',
  phone: '+91 98765 43210',
  city: 'Bengaluru',
  linkedin: 'https://linkedin.com/in/asha',
  github: 'https://github.com/asha',
  portfolio: 'https://asha.dev/',
  website: '',
  currentCompany: 'Northwind',
  currentTitle: 'AI Engineer',
  noticePeriod: '30 days',
  currentCtc: '24 LPA',
  expectedCtc: '32 LPA',
  currency: 'INR',
  workAuthorization: 'Authorized to work in India',
  needsSponsorship: 'no',
  willingToRelocate: '',
  gender: '',
  pronouns: '',
  veteranStatus: '',
  disabilityStatus: '',
  voiceNotes: '',
  experienceYears: 3,
  skills: ['python'],
  targetRoles: ['AI Engineer'],
  projects: [],
};

describe('parseGreenhouseForm', () => {
  it('turns questions into fields: the resume file (not the paste box), options with their values, EEO', () => {
    const fields = parseGreenhouseForm(greenhouse);
    expect(fields.map((f) => [f.name, f.type, f.required])).toEqual([
      ['first_name', 'text', true],
      ['email', 'email', true],
      ['resume', 'file', true],
      ['question_1', 'select', true],
      ['question_2', 'textarea', true],
      ['gender', 'select', false],
    ]);
    expect(fields[3]).toMatchObject({ options: ['Yes', 'No'], values: ['1', '0'] });
  });
});

describe('parseLeverForm', () => {
  it('reads the standard inputs, the links and every custom card', () => {
    expect(parseLeverForm(lever).map((f) => [f.name, f.type, f.label])).toEqual([
      ['name', 'text', 'Full name'],
      ['email', 'email', 'Email'],
      ['resume', 'file', 'Resume/CV'],
      ['urls[LinkedIn]', 'url', 'LinkedIn URL'],
      ['cards[c1][field0]', 'select', 'Will you require sponsorship?'],
      ['cards[c1][field1]', 'textarea', 'Why do you want to work at Palantir?'],
      ['comments', 'textarea', 'Additional information'],
    ]);
  });
});

describe('parseWorkableForm', () => {
  const fields = parseWorkableForm(workable);
  it('reads every question, and leaves the entries and the privacy box to the page', () => {
    expect(fields.map((f) => [f.name, f.type, f.required])).toEqual([
      ['firstname', 'text', true],
      ['lastname', 'text', true],
      ['email', 'email', true],
      ['phone', 'tel', false],
      ['address', 'text', true],
      ['avatar', 'file', false],
      ['resume', 'file', true],
      ['CA_16102', 'number', false],
      ['cover_letter', 'textarea', false],
      ['QA_13016137', 'select', true],
      ['QA_13016148', 'select', true],
      ['QA_13013564', 'multiselect', true],
      ['QA_12955608', 'text', true],
    ]);
    expect(JSON.stringify(fields)).not.toContain('Frankfurt');
  });
  it('gives a yes/no question its two answers, a list its choices, and a short box its limit', () => {
    const by = (name: string) => fields.find((f) => f.name === name)!;
    expect(by('QA_13016137').options).toEqual(['Yes', 'No']);
    expect(by('QA_13016148')).toMatchObject({
      options: ['Immediately', 'Within 1 month', 'More than 1 month'],
      values: ['6724432', '6724433', '6724434'],
    });
    expect(by('QA_12955608').help).toBe('At most 127 characters.');
    expect(by('CA_16102').help).toBe('A number only.');
    expect(by('phone').help).toBe(
      'The hiring team may use this number to contact you about this job. At most 255 characters.',
    );
  });
  it('never reads a box that takes only a yes, whatever it is called', () => {
    const box = { required: true, onlyTrueAllowed: true, type: 'boolean' };
    expect(
      parseWorkableForm([
        {
          fields: [
            { ...box, id: 'gdpr', label: 'I agree to the processing of my personal data' },
            { ...box, id: 'QA_7', label: 'I confirm that everything above is true' },
            { id: 'privacy_policy', label: 'Privacy policy', required: false, type: 'boolean' },
            { id: 'QA_8', label: 'Your portfolio', required: false, type: 'url' },
          ],
        },
      ]).map((f) => [f.name, f.type]),
    ).toEqual([['QA_8', 'url']]);
  });
  it('reads nothing from an answer that is no form, and skips a list that came without its choices', () => {
    expect(parseWorkableForm({ error: 'not found' })).toEqual([]);
    expect(
      parseWorkableForm([{ fields: [{ id: 'QA_1', label: 'Country', required: true, type: 'dropdown' }] }]),
    ).toEqual([]);
  });
  it('fills your own facts at once with no AI, and leaves the photo and the written answers', async () => {
    const r = await answerForm(fields, me, {
      job: { title: 'AI Engineer', company: 'Northwind', location: 'Remote (India)', description: '' },
      resumeText: '',
      tailoredText: null,
      deadline: 0,
      draft: false,
    });
    expect(r.fields.map((f) => [f.name, f.by, f.value])).toEqual([
      ['firstname', 'profile', 'Asha'],
      ['lastname', 'profile', 'Rao'],
      ['email', 'profile', 'asha@example.com'],
      ['phone', 'profile', '+91 98765 43210'],
      ['address', 'profile', 'Bengaluru'],
      ['avatar', 'you', ''],
      ['resume', 'profile', 'resume.pdf'],
      // A number question takes the figure alone: the box keeps only the digits of what is typed into it.
      ['CA_16102', 'profile', '32'],
      ['cover_letter', 'you', ''],
      ['QA_13016137', 'you', ''],
      ['QA_13016148', 'you', ''],
      ['QA_13013564', 'you', ''],
      ['QA_12955608', 'profile', '30 days'],
    ]);
    expect(r.model).toBeNull();
  });
});

describe('readApplicationForm', () => {
  afterEach(() => vi.unstubAllGlobals());
  const job = (externalId: string) => ({
    provider: 'workablejobs',
    identifier: null,
    externalId,
    applyUrl: 'https://jobs.workable.com/view/aUifyc2DaBXnXBvVjado4c/remote-ai-engineer-in-india-at-jove',
  });
  const id = '502f8e25-2932-4546-9d7e-29207298c741';

  it('reads the form of a Jobs by Workable job by the job’s id', async () => {
    const fetch = mockFetch({ [`/api/v1/jobs/${id}/form`]: workable });
    const form = await readApplicationForm(job(id));
    expect(form.source).toBe('workable');
    expect(form.fields).toHaveLength(13);
    expect(String(fetch.mock.calls[0][0])).toBe(
      `https://jobs.workable.com/api/v1/jobs/${id}/form?includeAccountMetadata=true`,
    );
  });
  it('falls back to the standard fields when the board has no form for the job', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetch({});
    expect((await readApplicationForm(job(id))).source).toBe('standard');
    const fetch = mockFetch({ [`/api/v1/jobs/${id}/form`]: [{ accountMetadata: {} }] });
    expect((await readApplicationForm(job(id))).source).toBe('standard');
    expect(fetch).toHaveBeenCalledTimes(1);
    // An id that is no job id of the board asks nothing.
    const none = mockFetch({});
    expect((await readApplicationForm(job('wk-1234'))).source).toBe('standard');
    expect(none).not.toHaveBeenCalled();
  });
});

describe('fillFromProfile', () => {
  const field = (name: string, label: string, type = 'text', options?: string[]) =>
    ({ name, label, type, required: false, ...(options ? { options } : {}) }) as Parameters<typeof fillFromProfile>[0];
  it('fills exact facts from the profile and the Application Kit', () => {
    expect(fillFromProfile(field('first_name', 'First Name'), me, '')?.value).toBe('Asha');
    expect(fillFromProfile(field('last_name', 'Last Name'), me, '')?.value).toBe('Rao');
    expect(fillFromProfile(field('q', 'LinkedIn Profile'), me, '')?.value).toBe('https://linkedin.com/in/asha');
    expect(fillFromProfile(field('q', 'When is the earliest you would want to start?'), me, '')?.value).toBe('30 days');
    expect(fillFromProfile(field('q', 'Expected CTC'), me, '')?.value).toBe('32 LPA (INR 32,00,000 a year)');
    expect(
      fillFromProfile(field('q', 'Will you require visa sponsorship?', 'select', ['Yes', 'No']), me, '')?.value,
    ).toBe('No');
    // "Authorized ... without the need for sponsorship" asks the opposite (Parspec, 2026-12-09).
    const parspec =
      'Are you currently authorized to work in the United States on a full-time basis without the need for sponsorship now or in the future?';
    expect(
      fillFromProfile(field('q', parspec, 'select', ['Yes', 'No - I would need sponsorship']), me, '')?.value,
    ).toBe('Yes');
    const abroad = { ...me, needsSponsorship: 'yes' as const };
    expect(
      fillFromProfile(field('q', parspec, 'select', ['Yes', 'No - I would need sponsorship']), abroad, '')?.value,
    ).toBe('No - I would need sponsorship');
  });
  it('declines EEO questions unless the kit says otherwise, and finds a school from the resume', () => {
    expect(
      fillFromProfile(field('gender', 'Gender', 'select', ['Male', 'Female', 'Decline To Self Identify']), me, '')
        ?.value,
    ).toBe('Decline To Self Identify');
    const male = { ...me, gender: 'Male' };
    expect(fillFromProfile(field('sex', 'Sex', 'select', ['Female', 'I identify as male']), male, '')?.value).toBe(
      'I identify as male',
    );
    const schools = Array.from({ length: 80 }, (_, i) => 'University ' + i).concat('IIT Madras');
    expect(
      fillFromProfile(field('q', 'Which university?', 'select', schools), me, 'B.Tech, IIT Madras, 2021')?.value,
    ).toBe('IIT Madras');
  });
  it('leaves what the profile does not say, and never answers legal consents', () => {
    expect(fillFromProfile(field('q', 'Why Anthropic?', 'textarea'), me, '')).toBeNull();
    expect(YOUR_CALL.test('I understand and agree to the terms of the Agreement to Arbitrate')).toBe(true);
    expect(YOUR_CALL.test('Why do you want to work here?')).toBe(false);
    expect(YOUR_CALL.test('Please double-check the information above and confirm it is accurate')).toBe(true);
    expect(fillFromProfile(field('location', 'Current location'), me, '')?.value).toBe('Bengaluru');
    expect(fillFromProfile(field('q', 'If yes, which Vista portfolio company?'), me, '')).toBeNull();
    // Another person's contact details are never yours.
    expect(
      fillFromProfile(field('q', 'If you were referred by someone, share their official email address'), me, ''),
    ).toBeNull();
    expect(fillFromProfile(field('e', 'Email'), me, '')?.value).toBe(me.email);
    // A taught bare country never beats the city: "India" in a place picker becomes Indianapolis.
    const taughtIndia = { ...me, learned: { 'current location': 'india' } };
    expect(fillFromProfile(field('location', 'Current location'), taughtIndia, '')?.value).toBe('Bengaluru');
    expect(fillFromProfile(field('q', 'What is your preferred work location?'), me, '')).toBeNull();
  });
});

describe('visa sponsorship', () => {
  const field = (name: string, label: string, type: string, options?: string[]) =>
    ({ name, label, type, required: false, ...(options ? { options } : {}) }) as Parameters<typeof fillFromProfile>[0];
  const ask = (type: 'select' | 'text', location: string | null, kit = me) =>
    fillFromProfile(
      field(
        'q',
        'Will you now or in the future require visa sponsorship?',
        type,
        type === 'select' ? ['Yes', 'No'] : undefined,
      ),
      kit,
      '',
      { location },
    )?.value;

  it('answers yes for a job abroad and no for one in India, on dropdowns and text boxes', () => {
    expect(ask('select', 'London, United Kingdom')).toBe('Yes');
    expect(ask('select', 'Toronto, ON (Hybrid)')).toBe('Yes');
    expect(ask('text', 'Remote - US')).toBe('Yes');
    expect(ask('select', 'Bengaluru, Karnataka, India')).toBe('No');
    expect(ask('text', 'Gurgaon')).toBe('No');
  });

  it('falls back to your Application Kit when the posting does not say where, and beats a taught answer', () => {
    expect(ask('select', 'Remote')).toBe('No');
    expect(ask('select', null, { ...me, needsSponsorship: '' })).toBeUndefined();
    const taught = { ...me, learned: { 'will you now or in the future require visa sponsorship': 'No' } };
    expect(ask('select', 'Berlin, Germany', taught)).toBe('Yes');
    expect(sponsorshipFor('Singapore', '')).toBe('yes');
  });
});

describe('applicationFormUrl', () => {
  const job = (provider: string, applyUrl: string, identifier = 'acme') => ({
    provider,
    identifier,
    externalId: '123',
    applyUrl,
  });
  it('opens the form itself on each ATS', () => {
    expect(applicationFormUrl(job('greenhouse', 'https://stripe.com/jobs/search?gh_jid=123', 'stripe'))).toBe(
      'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=123',
    );
    expect(applicationFormUrl(job('greenhouse', 'https://job-boards.eu.greenhouse.io/groww/jobs/123', 'groww'))).toBe(
      'https://job-boards.eu.greenhouse.io/embed/job_app?for=groww&token=123',
    );
    expect(applicationFormUrl(job('lever', 'https://jobs.lever.co/acme/186b763a-2a61-4563-8813-ff6b40c9c8a7'))).toBe(
      'https://jobs.lever.co/acme/186b763a-2a61-4563-8813-ff6b40c9c8a7/apply',
    );
    expect(applicationFormUrl(job('ashby', 'https://jobs.ashbyhq.com/acme/13cdde35-6d8c-49a0-9f22-b9771c95f715'))).toBe(
      'https://jobs.ashbyhq.com/acme/13cdde35-6d8c-49a0-9f22-b9771c95f715/application',
    );
    expect(applicationFormUrl(job('workday', 'https://x.wd5.myworkdayjobs.com/a/job/1'))).toBe(
      'https://x.wd5.myworkdayjobs.com/a/job/1',
    );
  });
});

describe('answerForm without drafting (the instant first fill)', () => {
  it('returns profile facts only and never calls the AI', async () => {
    const r = await answerForm(
      [
        { name: 'q0', label: 'Location', type: 'text', required: true },
        { name: 'q1', label: 'Why do you want to work here?', type: 'textarea', required: false },
      ],
      me,
      {
        job: { title: 'x', company: 'y', location: null, description: '' },
        resumeText: '',
        tailoredText: null,
        deadline: 0,
        draft: false,
      },
    );
    expect(r.fields.map((f) => [f.by, f.value])).toEqual([
      ['profile', 'Bengaluru'],
      ['you', ''],
    ]);
    expect(r.model).toBeNull();
  });
  it('puts your own cover letter in at once, the company named in its greeting', async () => {
    const letter = 'Dear Hiring Team,\n\nI build backend systems.\n\nThank you for your time,\nMe';
    const r = await answerForm(
      [
        { name: 'cover_letter', label: 'Cover Letter', type: 'file', required: false },
        { name: 'q1', label: 'Cover letter', type: 'textarea', required: false },
      ],
      { ...me, coverLetter: letter },
      {
        job: { title: 'x', company: 'Stripe', location: null, description: '' },
        resumeText: '',
        tailoredText: null,
        deadline: 0,
        draft: false,
      },
    );
    expect(r.coverLetter).toBe(namedLetter(letter, 'Stripe'));
    expect(r.coverLetter?.startsWith('Dear Stripe Hiring Team,\n\nI build')).toBe(true);
    expect(r.fields.map((f) => [f.by, f.type === 'file' ? f.value : String(f.value).slice(0, 23)])).toEqual([
      ['ai', 'Cover Letter.pdf'],
      ['ai', 'Dear Stripe Hiring Team'],
    ]);
  });
});

describe('fillPacket', () => {
  it('carries the questions RADAR read and whether more answers follow', () => {
    const p = fillPacket(
      'Acme',
      [{ name: 'email', label: 'Email', type: 'email', required: true, value: 'a@b.c', by: 'profile' }],
      undefined,
      {
        asked: ['Email', 'Why us?'],
        partial: true,
      },
    );
    expect(p).toMatchObject({
      asked: ['Email', 'Why us?'],
      partial: true,
      fields: [{ name: 'email', value: 'a@b.c' }],
    });
  });
});

describe('tooThin', () => {
  it('rejects a bare project name for a written question, keeps real short answers', () => {
    expect(tooThin({ type: 'textarea', label: 'Describe a time you worked with a customer' }, 'RADAR')).toBe(true);
    expect(tooThin({ type: 'textarea', label: 'Anything else?' }, 'No')).toBe(false);
    expect(tooThin({ type: 'text', label: 'Current company' }, 'WebVory')).toBe(false);
  });
});

describe('taught answers on choice questions', () => {
  it('match an option by meaning when no option is exact', () => {
    const me2 = { ...me, learned: { 'how did you first hear about this opportunity': 'Y Combinator job board' } };
    const f = {
      name: 'q',
      label: 'How did you first hear about this opportunity?',
      type: 'select' as const,
      required: true,
      options: ['LinkedIn', 'Job Board (Indeed, ZipRecruiter)', 'Other'],
    };
    expect(fillFromProfile(f, me2, '')?.value).toBe('Job Board (Indeed, ZipRecruiter)');
  });
  it('a "how did you hear (eg LinkedIn)" question never gets the LinkedIn URL', () => {
    const f = {
      name: 'h',
      label: 'How did you hear about Hex? (eg LinkedIn, Friend, Product Hunt, etc.)',
      type: 'text' as const,
      required: true,
    };
    expect(fillFromProfile(f, me, '')?.value || '').not.toMatch(/linkedin\.com/);
  });
});

describe('employment blocks', () => {
  it('use your own company and never put your notice period in a date', () => {
    const f = (label: string) => ({ name: 'x', label, type: 'text' as const, required: true });
    expect(fillFromProfile(f('Company name'), me, '')?.value).toBe(me.currentCompany);
    expect(fillFromProfile(f('Start date year'), me, '')).toBeNull();
  });
});

it('drops a sentence naming a cloud service the resume never names', () => {
  expect(
    dropUnsupportedFigures(
      'I have worked with ECS, RDS and S3 in production. I manage deploys with Docker.',
      'Docker FastAPI',
    ),
  ).toBe('I manage deploys with Docker.');
});

it('teamCredit keeps a long sentence that says more than the figure', () => {
  const s =
    "Pogo's mission to help people earn from their own data matches what I like building, and my FastAPI work brought p95 latency from 1.2s to 660ms.";
  expect(teamCredit(s)).toBe(s.replace(/\.$/, ', together with the US engineers.'));
});

it('dropUnsupportedFigures keeps a sentence with a.m. and p.m. times', () => {
  const s = 'Sí, puedo trabajar de 9:00 a.m. a 6:00 p.m. desde Chandigarh.';
  expect(dropUnsupportedFigures(s, '')).toBe(s);
});

it('dropUnaskedStatus keeps a tax line only where the question asks about it', () => {
  const s = 'I live in Chandigarh, India and do not hold a US tax ID or local residency status.';
  expect(dropUnaskedStatus(s, 'Any other relevant information?')).toBe('');
  expect(dropUnaskedStatus('I enjoy agents. ' + s, 'Anything else?')).toBe('I enjoy agents.');
  expect(dropUnaskedStatus(s, 'Do you have a US tax ID?')).toBe(s);
  expect(
    dropUnaskedStatus('I live in Chandigarh, India and do not hold local US legal or tax status.', 'Anything else?'),
  ).toBe('');
});

it('IF_OTHER marks an "if you answered Other, please specify" follow-up', () => {
  expect(IF_OTHER.test("If you answered 'Other', please specify")).toBe(true);
  expect(IF_OTHER.test('If other, please specify')).toBe(true);
  expect(IF_OTHER.test('Other comments')).toBe(false);
  expect(IF_OTHER.test('If you selected another European country or other, please specify')).toBe(false);
});

it('TAKE_HOME marks a take-home question as yours', () => {
  expect(TAKE_HOME.test('Complete the Takehome')).toBe(true);
  expect(TAKE_HOME.test('Link to your take-home exercise')).toBe(true);
  expect(TAKE_HOME.test('Why do you want to work at Composio?')).toBe(false);
});

it('dropInventedScene cuts a 3 a.m. pager joke written in words', () => {
  expect(
    dropInventedScene(
      'I build agents that teams run every day without paging anybody at three in the morning. At WebVory I built AgentHub.',
    ),
  ).toBe('At WebVory I built AgentHub.');
});

it("dropInventedScene cuts a joke at people's expense and keeps the fact", () => {
  expect(
    dropInventedScene(
      'I use coding agents to write my test suites, which is much faster than explaining things to humans who just nod. EVES writes the prompts.',
    ),
  ).toBe('I use coding agents to write my test suites. EVES writes the prompts.');
});

it('teamCredit does not tell the streaming work twice', () => {
  expect(teamCredit('I worked with the US team on async FastAPI streaming. My p95 went from 1.2s to 660ms.')).toBe(
    'I worked with the US team on async FastAPI streaming. Together we brought p95 latency from 1.2s to 660ms.',
  );
});

describe('abroadPay', () => {
  it('a European currency starts from your euro figure', () => {
    const job = { location: 'Poland - Remote', description: 'B2B', rates: { EUR: 0.9, PLN: 3.8 } };
    const own = { expectedEur: '35000', expectedUsd: '40000' };
    expect(abroadPay(job, 'text', own, 'Expected monthly compensation (in PLN)')).toBe(
      'PLN 12k a month; open to discussion',
    );
  });
  it('answers a job abroad in its currency, at the middle of the posted range, and India in lakhs', () => {
    expect(
      abroadPay({ location: 'San Francisco', salary: { min: 120000, max: 160000, currency: 'USD' } }, 'text'),
    ).toMatch(/^USD 140k a year/);
    expect(abroadPay({ location: 'London', description: 'Pay: £60,000 - £80,000' }, 'text')).toMatch(/^GBP 70k a year/);
    expect(abroadPay({ location: 'Remote (US)', description: 'Range $90k to $110k' }, 'number')).toBe('100000');
    expect(
      abroadPay({ location: 'Heidelberg', description: 'We build LLMs.' }, 'text', {
        expectedEur: '35000',
        expectedUsd: '40000',
      }),
    ).toMatch(/^EUR 35k/);
    expect(abroadPay({ location: 'Bengaluru' }, 'text')).toBeNull();
  });

  it('answers with your own euro or dollar figure when you set one', () => {
    const own = { expectedEur: '35000', expectedUsd: '40,000' };
    expect(abroadPay({ location: 'Madrid, Spain', description: 'neural nets' }, 'text', own)).toBe(
      'EUR 35k a year; open to discussion',
    );
    // A posted range above your figure: its middle (owner, 2026-12-21).
    expect(abroadPay({ location: 'Remote (US)', description: 'Range $90k to $110k' }, 'number', own)).toBe('100000');
    expect(abroadPay({ location: 'London', description: 'Pay: £60,000 - £80,000' }, 'text', own)).toMatch(
      /^GBP 70k a year/,
    );
    expect(abroadPay({ location: 'Bengaluru' }, 'text', own)).toBeNull();
  });

  it('answers a remote job in dollars unless the posting reads Indian (DistantJob, 2026-12-09)', () => {
    const own = { expectedEur: '35000', expectedUsd: '40000' };
    const distantJob = { location: 'Remote', description: 'a fully remote, long-term opportunity' };
    expect(abroadPay(distantJob, 'text', own)).toBe('USD 40k a year; open to discussion');
    expect(abroadPay({ location: 'Remote', description: 'CTC up to 18 LPA' }, 'text', own)).toBeNull();
    expect(abroadPay({ location: '', description: 'Work from anywhere in India' }, 'text', own)).toBeNull();
    expect(abroadPay({ location: 'Remote', description: 'Paid in € monthly' }, 'text', own)).toBe(
      'EUR 35k a year; open to discussion',
    );
  });

  it('asks in the currency the form names, per month when it says so, in its language (Multiplica, 2026-12-08)', () => {
    const job = { location: 'Mexico City, Mexico City, Mexico (Remote)', rates: { MXN: 18.3 } };
    const label = 'Indícanos tus Pretensiones Salariales (Pesos Mexicanos/ANTES DE DESCUENTOS/ al mes)';
    const own = { expectedEur: '35000', expectedUsd: '40000' };
    expect(abroadPay(job, 'textarea', own, label)).toBe('MXN 61k al mes, negociable');
    expect(abroadPay(job, 'number', own, label)).toBe('61000');
    expect(abroadPay(job, 'text', own, 'Expected yearly salary (MXN)')).toBe('MXN 732k a year; open to discussion');
    // No rate today: the dollar figure, still true.
    expect(abroadPay({ location: job.location }, 'text', own, label)).toBe('USD 3,300 al mes, negociable');
    // New Mexico is in the US.
    expect(abroadPay({ location: 'Albuquerque, New Mexico' }, 'text', own)).toBe('USD 40k a year; open to discussion');
  });
});

describe('currencyIn', () => {
  it('reads the currency from a code, a symbol, a name or a place', () => {
    expect(currencyIn('Salary (Pesos Mexicanos)')).toBe('MXN');
    expect(currencyIn('Expected salary in GBP')).toBe('GBP');
    expect(currencyIn('£ per year')).toBe('GBP');
    expect(currencyIn('Toronto, Canada')).toBe('CAD');
    expect(currencyIn('London, Ontario, Canada')).toBe('CAD');
    expect(currencyIn('Calgary, AB')).toBe('CAD');
    expect(currencyIn('Remote, on-site twice a week')).toBeNull();
    expect(currencyIn('Expected salary')).toBeNull();
  });
});

describe('isCoverLetter', () => {
  it('spots a cover letter box or upload, and leaves the resume alone', () => {
    expect(isCoverLetter({ label: 'Cover letter (Optional)', name: 'q3' })).toBe(true);
    expect(isCoverLetter({ label: 'Attach', name: 'cover_letter' })).toBe(true);
    expect(isCoverLetter({ label: 'Motivation letter', name: 'q' })).toBe(true);
    expect(isCoverLetter({ label: 'Resume/CV', name: 'resume' })).toBe(false);
    expect(isCoverLetter({ label: 'Which book cover do you like?', name: 'q' })).toBe(false);
  });
  it("takes Lever's Additional information box and SmartRecruiters' message, not a resume upload's hint", () => {
    const lever = parseLeverForm('<textarea name="comments"></textarea>').find((f) => f.name === 'comments')!;
    expect(isCoverLetter(lever)).toBe(true);
    expect(isCoverLetter({ label: 'Message to the Hiring Team', name: 'q', type: 'textarea' })).toBe(true);
    expect(isCoverLetter({ label: 'Resume', name: 'resume', type: 'file', help: 'Resume and cover letter' })).toBe(
      false,
    );
  });
});

describe('missingTool', () => {
  const resume = 'Python, FastAPI, pgvector, LangChain, OpenAI, Gemini, RAG, Docker';
  it('names a tool the materials never mention (Multiplica, 2026-12-09)', () => {
    expect(missingTool('¿Tienes experiencia trabajando directamente con Dify?', resume)).toBe('Dify');
    expect(missingTool('¿Tienes experiencia desarrollando flujos de automatización en n8n con lógica?', resume)).toBe(
      'n8n',
    );
    expect(missingTool('Do you have experience with LangChain?', resume)).toBeNull();
    expect(missingTool('Why do you want to work with us?', resume)).toBeNull();
  });
});

describe('open questions belong to one job', () => {
  it('never reuses "Additional Information" or "Why <company>"', () => {
    expect(taughtFor({ 'additional information': 'x' }, 'Additional Information')).toBeUndefined();
    expect(
      taughtFor({ 'anything else you d like to share': 'x' }, "Anything else you'd like to share?"),
    ).toBeUndefined();
    expect(taughtFor({ 'why anthropic': 'x' }, 'Why Anthropic?')).toBeUndefined();
  });
});

describe('made-up meetings', () => {
  it('drops a sentence about how long meetings run', () => {
    expect(
      dropInventedScene(
        'EVES transcribes calls live. It is lucky since those engineering meetings usually go on for two hours. I ship.',
      ),
    ).toBe('EVES transcribes calls live. I ship.');
  });
});

describe('dropUnsupportedFigures', () => {
  it('drops a sentence whose figure the resume never gives', () => {
    const resume = 'RADAR collects jobs from 30 sources. 251 tests. p95 1.2s to 660ms.';
    expect(
      dropUnsupportedFigures(
        'I built RADAR from 30 sources. It is backed by 230 tests. Claude cut my time in half.',
        resume,
      ),
    ).toBe('I built RADAR from 30 sources.');
    expect(dropUnsupportedFigures('p95 went from 1.2s to 660ms.', resume)).toBe('p95 went from 1.2s to 660ms.');
  });
});

describe('taught city', () => {
  it('a city taught for "Location" never beats where you live', () => {
    expect(taughtFor({ location: 'New York' }, 'Location (City)')).toBeUndefined();
    expect(taughtFor({ location: 'New York' }, 'Location')).toBeUndefined();
  });
});

describe('location search list', () => {
  it('"Location (City)" with no options gets where you live', () => {
    const box = { name: 'lc', label: 'Location (City)', type: 'select', required: true } as Parameters<
      typeof fillFromProfile
    >[0];
    expect(fillFromProfile(box, { ...me, city: 'Chandigarh, India' }, '')?.value).toBe('Chandigarh, India');
    const offices = { ...box, options: ['Madrid', 'London', 'New York'] } as Parameters<typeof fillFromProfile>[0];
    expect(fillFromProfile(offices, { ...me, city: 'Chandigarh, India' }, '')).toBeNull();
  });
});

describe('taught place', () => {
  it('a bare yes or no never answers Location', () => {
    expect(taughtFor({ location: 'No' }, 'Location')).toBeUndefined();
    expect(taughtFor({ country: 'No' }, 'Country')).toBeUndefined();
  });
});

describe('RESIDE_THERE', () => {
  it('asks whether you live where the job is', () => {
    expect(
      RESIDE_THERE.test(
        'Do you currently reside in the location where the role is posted? We do not support relocation',
      ),
    ).toBe(true);
    expect(RESIDE_THERE.test('Are you willing to relocate?')).toBe(false);
    expect(RESIDE_THERE.test('Are you currently based in the country this role is based in?')).toBe(true);
  });
});

describe('RESIDE_HERE', () => {
  it('spots an option saying you live where the job is (Talkdesk, 2026-12-09)', () => {
    expect(RESIDE_HERE.test('Yes, I currently reside in the hiring region.')).toBe(true);
    expect(RESIDE_HERE.test('No, but I am willing to relocate')).toBe(false);
  });
});

describe('NEVER_NAME', () => {
  it('catches employers the owner never names', () => {
    expect(NEVER_NAME.test('I built an NLP pipeline for IOTA')).toBe(true);
    expect(NEVER_NAME.test('at FAR Labs')).toBe(true);
    expect(NEVER_NAME.test('a quota of iotas')).toBe(false);
  });
});

describe('gradFits', () => {
  const resume = 'EDUCATION\nB.E. Computer Science Chandigarh University 2022 – 2026';
  it('compares the class year with the resume', () => {
    expect(gradFits('Are you a 2027 Spring Graduate who can commit 20 hours per week?', resume)).toBe(false);
    expect(gradFits('Are you graduating in 2026?', resume)).toBe(true);
    expect(gradFits('Graduation Year', resume)).toBeNull();
  });
});

describe('pay questions', () => {
  it('"behaved differently than expected" is not a salary question', () => {
    const f = {
      name: 'b',
      label: 'Tell us about a time an AI/LLM system you built behaved differently than expected',
      type: 'textarea' as const,
      required: true,
    };
    expect(fillFromProfile(f, me, '')?.value || '').not.toMatch(/USD|EUR|LPA|40k/);
  });
});

describe('FAR_AWAY', () => {
  it('spots a place answer outside India', () => {
    expect(FAR_AWAY.test('Another European Country')).toBe(true);
    expect(FAR_AWAY.test('Other')).toBe(false);
  });
});

describe('abroadPay with a rate', () => {
  it('the middle of the posted range beats your own figure (owner, 2026-12-21)', () => {
    const job = { location: 'London', description: 'Pay: £60,000 - £85,000', rates: { GBP: 0.8 } as never };
    expect(abroadPay(job, 'text', { expectedUsd: '40000' })).toMatch(/^GBP 73k a year/);
  });
  it('a US job at a European company is asked in dollars, and a perk is not the package (n8n, 2026-12-21)', () => {
    const job = {
      location: 'Remote (US)',
      description: 'n8n is based in Berlin. We give you a €1,000 learning budget each year. We raised $60,000k.',
      rates: { USD: 1, EUR: 0.93 } as never,
    };
    expect(abroadPay(job, 'text', { expectedUsd: '40000', expectedEur: '35000' })).toBe(
      'USD 40k a year; open to discussion',
    );
    // A figure the words beside it call pay is still the package.
    expect(abroadPay({ location: 'Remote, Portugal', description: 'Pay: $12K a year.' }, 'text')).toMatch(/^USD 15k/);
  });
});

describe('dropSourceClaim', () => {
  it('removes a made-up "where I saw it" sentence', () => {
    expect(dropSourceClaim('I saw the posting on Hacker News. At WebVory, I built streaming services.')).toBe(
      'At WebVory, I built streaming services.',
    );
    expect(dropSourceClaim('I built RADAR. I found the role on LinkedIn. It works.')).toBe('I built RADAR. It works.');
  });
});

describe('job-specific answers', () => {
  it('a learned cover letter is never reused on another job', () => {
    expect(taughtFor({ 'cover letter': 'I would love to do that work at Seeq.' }, 'Cover Letter')).toBeUndefined();
  });
});

describe('source questions', () => {
  const field = (name: string, label: string) =>
    ({ name, label, type: 'text', required: false }) as Parameters<typeof fillFromProfile>[0];
  it('any wording of "how did you hear" gets the careers page, never "heard of us before"', () => {
    expect(fillFromProfile(field('q1', 'How did you hear about iwoca and/or this role?'), me, '')?.value).toBe(
      'Company careers page',
    );
    expect(fillFromProfile(field('q2', 'Have you heard about Boosta before?'), me, '')?.value).not.toBe(
      'Company careers page',
    );
  });
});

describe('school name', () => {
  const field = (name: string, label: string) =>
    ({ name, label, type: 'text', required: true }) as Parameters<typeof fillFromProfile>[0];
  it('a School Name box gets the university from the resume', () => {
    const resume = 'EDUCATION\nChandigarh University | B.E. Computer Science Engineering | 2022 - 2026';
    expect(fillFromProfile(field('school', 'School Name'), me, resume)?.value).toBe('Chandigarh University');
    const own =
      'B.E. Computer Science Engineering (AI/ML Specialization) 2022 – 2026\nChandigarh University · Coursework: DBMS';
    expect(fillFromProfile(field('school', 'School Name'), me, own)?.value).toBe('Chandigarh University');
    expect(fillFromProfile(field('ln', 'Legal First and Last Name'), me, own)?.value).toBe(me.fullName);
    expect(fillFromProfile(field('s2', 'School Name For most recent or in progress degree.'), me, own)?.value).toBe(
      'Chandigarh University',
    );
    expect(fillFromProfile(field('gy', 'School graduation year'), me, resume)?.value).not.toBe('Chandigarh University');
  });
});

describe('team credit', () => {
  it('the p95 drop is credited to the team', () => {
    expect(teamCredit('I cut our LLM p95 latency from 1.2s to 660ms.')).toBe(
      'We cut our LLM p95 latency from 1.2s to 660ms.',
    );
    expect(teamCredit('I built AgentHub.')).toBe('I built AgentHub.');
    expect(teamCredit('Then I reduced p95 latency.')).toBe('Then we reduced p95 latency.');
  });
});

describe('notice wording', () => {
  it('"How much notice do you need" is a start question', () => {
    expect(START_QUESTION.test('how much notice do you need to provide in order to start a new position')).toBe(true);
  });
});

describe('true p95 and no invented scenes', () => {
  it('a solo p95 sentence becomes the team one', () => {
    const out = teamCredit(
      'I go deepest in Python. I refactored the pipeline. This dropped our p95 latency from 1.2s to 660ms. I like async.',
    );
    expect(out).toContain('With the US engineers');
    expect(out).not.toContain('dropped our p95');
    expect(teamCredit('With the US team we brought p95 to 660ms.')).toBe('With the US team we brought p95 to 660ms.');
  });
  it('a made-up scene is dropped', () => {
    expect(dropInventedScene('It took 251 tests. Debugging while sitting at a funeral is character building.')).toBe(
      'It took 251 tests.',
    );
  });
});

it('neverUsed picks "Never used one" for tools missing from the resume', () => {
  const f = {
    label:
      'Which best describes your hands-on experience with an LLM observability or eval tool (e.g. Langfuse, LangSmith, Braintrust)?',
    value: 'Use one regularly today',
    options: ['Never used one', 'Used one at a previous job', 'Use one regularly today'],
  };
  expect(neverUsed(f, 'FastAPI, pgvector, RAG')).toBe('Never used one');
  expect(neverUsed(f, 'Tracing with LangSmith')).toBe(null);
});

it('dropInventedScene cuts "than my previous attempts at ad campaigns" and keeps the fact', () => {
  expect(
    dropInventedScene(
      'I built AgentHub, keeping uptime at 99.9% while hoping the businesses we reach use better tech than my previous attempts at ad campaigns.',
    ),
  ).toBe('I built AgentHub, keeping uptime at 99.9%.');
});
