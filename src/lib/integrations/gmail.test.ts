import { describe, expect, it } from 'vitest';
import {
  classifyEmail,
  employerFromMail,
  isRecruitingMail,
  matchApplication,
  matchByLink,
  messageBodies,
  nextStage,
  roleFromMail,
  type Application,
} from './gmail';

describe('classifyEmail', () => {
  it('reads the common recruiter replies', () => {
    expect(classifyEmail('Your application to Stripe', 'Thank you for applying to the Backend Engineer role.')).toBe(
      'received',
    );
    expect(
      classifyEmail(
        'Update on your application',
        'Unfortunately, we have decided to move forward with other candidates.',
      ),
    ).toBe('rejection');
    expect(classifyEmail('Next steps', 'We would love to schedule a call. Please share your availability.')).toBe(
      'interview',
    );
    expect(classifyEmail('Coding challenge', 'Please complete this HackerRank assessment within 5 days.')).toBe(
      'assessment',
    );
    expect(classifyEmail('Offer letter', 'We are pleased to offer you the position.')).toBe('offer');
  });

  it('treats a rejection that mentions interviews as a rejection, and ignores unrelated mail', () => {
    expect(classifyEmail('Interview update', 'We will not be moving forward to the interview stage.')).toBe(
      'rejection',
    );
    expect(classifyEmail('Update', "We won't be proceeding with your application.")).toBe('rejection');
    // Good news without an invitation moves nothing until the invitation itself arrives.
    expect(classifyEmail('Next steps', 'We are excited to move forward with your application!')).toBeNull();
    expect(classifyEmail('Your order has shipped', 'Track your package.')).toBeNull();
  });

  it('finds a rejection below the thanks, but not a stray "unfortunately" in a confirmation footer', () => {
    const thanks = 'Thank you for your interest in Cohere and the Forward Deployed Engineer role.';
    expect(
      classifyEmail(
        'Your application to Cohere',
        thanks,
        thanks + ' After careful review we have decided to move forward with other candidates.',
      ),
    ).toBe('rejection');
    expect(
      classifyEmail(
        'Application received',
        'Thank you for applying!',
        'Unfortunately we cannot reply to every applicant.',
      ),
    ).toBe('received');
  });
});

describe('matchApplication', () => {
  const apps: Application[] = [
    { id: 'w', stage: 'applied', title: 'Data Engineer', company: 'Wise', applied_at: '2026-09-01' },
    { id: 's1', stage: 'applied', title: 'Backend Engineer', company: 'Stripe', applied_at: '2026-09-10' },
    { id: 's2', stage: 'applied', title: 'AI Engineer', company: 'Stripe', applied_at: '2026-09-20' },
  ];

  it('needs the company as a whole word', () => {
    expect(matchApplication('Otherwise we will be in touch', apps)).toBeNull();
    expect(matchApplication('Wise Recruiting <no-reply@wise.com>', apps)?.id).toBe('w');
  });

  it('prefers the role named in the email, else the latest application', () => {
    expect(matchApplication('Stripe: your Backend Engineer application', apps)?.id).toBe('s1');
    expect(matchApplication('Stripe <jobs@stripe.com> thanks for applying', apps)?.id).toBe('s2');
  });
  it('files mail about a role none of your applications has as a new application, not under the latest one', () => {
    expect(matchApplication('Stripe <jobs@stripe.com> about your application', apps, 'Data Scientist')).toBeNull();
    expect(matchApplication('Stripe <jobs@stripe.com> about your application', apps, 'backend engineer')?.id).toBe(
      's1',
    );
  });
});

describe('mail from an application RADAR never saw', () => {
  it('reads the employer from the subject, the sender name, or the sender domain', () => {
    expect(employerFromMail('no-reply@us.greenhouse-mail.io', 'Thank you for applying to Cohere!')).toBe('Cohere');
    expect(employerFromMail('Cohere Talent <no-reply@ashbyhq.com>', 'Thank you for your interest')).toBe('Cohere');
    expect(employerFromMail('LinkedIn <jobs-noreply@linkedin.com>', 'Your application was sent to Cohere')).toBe(
      'Cohere',
    );
    expect(employerFromMail('Stripe Recruiting Team <careers@stripe.com>', 'Update')).toBe('Stripe');
    expect(employerFromMail('careers@scale.com', 'Update on your application')).toBe('Scale');
    expect(employerFromMail('Greenhouse <no-reply@greenhouse.io>', 'Update on your application')).toBeNull();
  });

  it('reads the role when the email names it', () => {
    expect(
      roleFromMail('Thank you', 'We received your application for the Forward Deployed Engineer position at Cohere.'),
    ).toBe('Forward Deployed Engineer');
    expect(roleFromMail('Your application for Backend Engineer, Payments', '')).toBe('Backend Engineer');
    expect(roleFromMail('Thank you for applying', 'We will review it soon.')).toBeNull();
    // "Applying to Okta" names the company, not a role.
    expect(roleFromMail('Thank you for applying to Okta!', '')).toBeNull();
    expect(roleFromMail('Thanks for applying for Data Engineer at Okta', '')).toBe('Data Engineer');
  });

  it('picks the application sent before the mail when the role is not named, and one role in two spellings', () => {
    const apps: Application[] = [
      {
        id: 'fde',
        stage: 'applied',
        title: 'Forward Deployed Engineer',
        company: 'Scale AI',
        applied_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'swe',
        stage: 'applied',
        title: 'Software Engineer',
        company: 'Scale AI',
        applied_at: '2026-12-05T10:00:00Z',
      },
    ];
    expect(matchApplication('Thank you for applying to Scale AI', apps, null, '2026-12-01T10:03:00Z')?.id).toBe('fde');
    expect(matchApplication('Thank you for applying to Scale AI', apps)?.id).toBe('swe');
    const reaktor: Application[] = [
      { id: 'r', stage: 'applied', title: 'AI Developer - LLM Applications', company: 'Reaktor', applied_at: null },
    ];
    expect(matchApplication('Reaktor\nAI Developer (Helsinki)', reaktor, 'AI Developer (Helsinki)')?.id).toBe('r');
  });

  it('opens an application only from recruiting mail, never from a newsletter', () => {
    expect(isRecruitingMail('Cohere Talent <no-reply@ashbyhq.com>', 'Thank you for your interest')).toBe(true);
    expect(isRecruitingMail('Acme <news@acme.com>', 'Your application was received')).toBe(true);
    expect(isRecruitingMail('Acme <news@acme.com>', 'Thank you for your interest in our webinar')).toBe(false);
    expect(isRecruitingMail('Coursera <no-reply@coursera.org>', 'Take a free skills assessment')).toBe(false);
  });
});

describe('messageBodies', () => {
  const b64 = (s: string) => Buffer.from(s, 'utf-8').toString('base64url');
  it('finds the HTML and plain-text parts at any depth, and a bare single-part body', () => {
    const nested = {
      mimeType: 'multipart/mixed',
      parts: [
        {
          mimeType: 'multipart/alternative',
          parts: [
            { mimeType: 'text/plain', body: { data: b64('Hello — plain') } },
            { mimeType: 'text/html', body: { data: b64('<p>Hello</p>') } },
          ],
        },
      ],
    };
    expect(messageBodies(nested)).toEqual({ html: '<p>Hello</p>', text: 'Hello — plain' });
    expect(messageBodies({ body: { data: b64('<div>only html</div>') } })).toEqual({
      html: '<div>only html</div>',
      text: '',
    });
    expect(messageBodies(undefined)).toEqual({ html: '', text: '' });
  });
});

describe('nextStage', () => {
  it('only moves applications forward, and a rejection closes any open one', () => {
    expect(nextStage('interview', 'applied')).toBe('interview');
    expect(nextStage('assessment', 'interview')).toBeNull();
    expect(nextStage('rejection', 'interview')).toBe('rejected');
    expect(nextStage('received', 'applied')).toBeNull();
    expect(nextStage('interview', 'offer')).toBeNull();
    expect(nextStage('offer', 'rejected')).toBeNull();
  });
});

describe('classifyEmail on real mail (2026-10-14)', () => {
  it('keeps confirmations as confirmations, even when they mention next steps or interviews', () => {
    expect(
      classifyEmail(
        'Thanks for applying to Happl!',
        'Thank you for applying for the Backend Engineer role at Happl! We will get back to you if there are next steps.',
      ),
    ).toBe('received');
    expect(
      classifyEmail('ascendion Application Successful | Ace your interview using PrepAI’s personalised Q&A', ''),
    ).toBe('received');
  });

  it('reads real invitations and expired assessments', () => {
    expect(classifyEmail('Interview invitation: Backend Engineer', 'Please pick a slot that suits you.')).toBe(
      'interview',
    );
    expect(classifyEmail('Thanks for applying', 'We would like to schedule a call. Share your availability.')).toBe(
      'interview',
    );
    expect(classifyEmail('Your Ramp assessment link has expired', '')).toBe('expired');
    expect(nextStage('expired', 'screening')).toBe('withdrawn');
    expect(classifyEmail('Time-Sensitive: Complete Your Interview Today', '')).toBe('interview');
  });
});

describe('matchApplication, spellings seen in Dec 2026', () => {
  const app = (company: string, title: string) => ({
    id: company,
    stage: 'applied' as const,
    title,
    company,
    applied_at: null,
  });
  it('finds Tonic AI from a Tonic.ai mail, and Baseten with a dash for a comma', () => {
    expect(
      matchApplication('Thanks for applying to Tonic.ai', [app('Tonic AI', 'Forward Deployed Engineer')])?.id,
    ).toBe('Tonic AI');
    expect(
      matchApplication(
        'Baseten <no-reply@ashbyhq.com>\nSoftware Engineer - Core Platform (Agent Infra)',
        [app('Baseten', 'Software Engineer, Core Platform (Agent Infra)')],
        'Software Engineer - Core Platform (Agent Infra)',
      )?.id,
    ).toBe('Baseten');
    expect(
      matchApplication('Thank you for applying to Mistral AI', [app('Mistral.Ai', 'Applied AI Engineer')])?.id,
    ).toBe('Mistral.Ai');
  });
  it('still keeps other companies apart', () => {
    expect(matchApplication('Thanks for applying to Stripe', [app('Strip', 'Engineer')])).toBeNull();
  });
  it("files Clara's mail under Clara Lending: the first word, backed by the domain or the role", () => {
    const clara = [app('Clara Lending', 'AI-Native Engineer, New Grad (Hybrid)')];
    const receipt = 'no-reply@clara.team\nThank you: we received your application to join Clara';
    expect(matchApplication(receipt, clara)?.id).toBe('Clara Lending');
    const invite =
      'Clara Recruiter <talent@mail.example.com>\nYour video interview and test for AI-Native Engineer, New Grad';
    expect(matchApplication(invite, clara)?.id).toBe('Clara Lending');
    // The first word alone, with neither the domain nor the role behind it, is not enough.
    expect(matchApplication('Jobs <x@mail.example.com>\nThanks for applying to Clara', clara)).toBeNull();
    // A common first word never stands for the company.
    expect(matchApplication('open@open.dev\nThanks for applying', [app('Open Systems', 'Engineer, Data')])).toBeNull();
  });
});

describe('classifyEmail, conditions are not verdicts', () => {
  it("reads Clara's receipt as received, and a real rejection after thanks as a rejection", () => {
    const body =
      "We've received your application and will be in touch if your qualifications match the role. If you're not selected for this position, keep an eye on our jobs page.";
    expect(classifyEmail('Thank you: we received your application to join Clara', '', body)).toBe('received');
    expect(
      classifyEmail(
        'Thank you for applying to Northwind',
        '',
        'If you have any questions, write to us. We have decided to move forward with other candidates.',
      ),
    ).toBe('rejection');
  });
});

describe('matchByLink', () => {
  const app = (id: string, company: string, url: string): Application => ({
    ...{ id, company, stage: 'applied', title: 'Engineer', applied_at: null, urls: [url, null] },
  });
  const apps = [
    app('mail', 'Alder Labs', 'https://mail.google.com/'),
    app('a', 'Alder Labs', 'https://www.linkedin.com/jobs/view/4100000001/'),
    app('b', 'Birch Health', 'https://www.linkedin.com/jobs/view/4100000002/'),
  ];
  const said = 'LinkedIn\nAsha, your application was sent to Alder Labs';
  const link = (n: number) =>
    `<a href="https://www.linkedin.com/comm/jobs/view/410000000${n}/?trackingId=x&amp;refId=y">`;

  it('finds the posting a mail links to, and not the similar jobs under it', () => {
    expect(matchByLink(said, link(2) + link(1), apps)?.id).toBe('a');
    expect(matchByLink(said, link(2) + 'https://mail.google.com/', apps)).toBeNull();
  });
});
