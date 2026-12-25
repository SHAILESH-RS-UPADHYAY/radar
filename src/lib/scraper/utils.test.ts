import { afterEach, describe, expect, it } from 'vitest';
import {
  extractSkills,
  htmlToText,
  inferExperience,
  inferWorkType,
  isRelevantTitle,
  setWantedRoles,
  jobKey,
  normalizeSkill,
  parseSalaryRange,
  skillMentions,
  tidyLocation,
  toIso,
} from './utils';

describe('tidyLocation', () => {
  it('closes the gap an empty region leaves, and changes nothing else', () => {
    expect(tidyLocation('Bangalore, , India')).toBe('Bangalore, India');
    expect(tidyLocation('bengaluru, ,India; Hyderabad, , India ')).toBe('bengaluru, India; Hyderabad, India');
    expect(tidyLocation(' , Dubai,')).toBe('Dubai');
    expect(tidyLocation(' , ')).toBe('');
    for (const same of ['Bengaluru, Karnataka, India', 'Remote', 'Pune / Remote', 'Not specified'])
      expect(tidyLocation(same)).toBe(same);
  });
});

describe('htmlToText', () => {
  it('decodes Greenhouse double-escaped HTML and keeps paragraphs apart from lists', () => {
    expect(htmlToText('&lt;p&gt;Build &amp;amp; ship&lt;/p&gt;&lt;ul&gt;&lt;li&gt;APIs&lt;/li&gt;&lt;/ul&gt;')).toBe(
      'Build & ship\n\n• APIs',
    );
  });
  it('keeps the shape of a real posting: headings, paragraphs, bullets', () => {
    expect(
      htmlToText(
        '<h2><strong>About the role</strong></h2><p>You will <b>own</b> the API.<br>Remote OK.</p><h3>Requirements</h3><ul><li>3+ years</li><li>Go</li></ul>',
      ),
    ).toBe('About the role\n\nYou will own the API.\nRemote OK.\n\nRequirements\n\n• 3+ years\n• Go');
  });
  it('handles plain HTML and empty input', () => {
    expect(htmlToText('<b>Hi</b>&nbsp;there')).toBe('Hi there');
    expect(htmlToText(null)).toBe('');
  });
});

describe('skillMentions', () => {
  it('names every place a skill is written, in the words used there', () => {
    expect(skillMentions('Agentic workflows, then AI agents in Go')).toEqual([
      { skill: 'go', said: 'Go' },
      { skill: 'ai agents', said: 'Agentic' },
      { skill: 'ai agents', said: 'AI agents' },
    ]);
    expect(skillMentions('')).toEqual([]);
  });
});

describe('extractSkills', () => {
  it('uses word boundaries so Go ≠ Google and Java ≠ JavaScript', () => {
    expect(extractSkills('We use Google Docs')).not.toContain('go');
    expect(extractSkills('JavaScript only')).toEqual(['javascript']);
  });
  it('maps aliases to one canonical skill', () => {
    expect(extractSkills('ReactJS, k8s and Postgres')).toEqual(
      expect.arrayContaining(['react', 'kubernetes', 'postgresql']),
    );
    expect(extractSkills('C++ and C#')).toEqual(expect.arrayContaining(['c++', 'c#']));
  });
  it('does not read "Go-to-market" as the Go language', () => {
    expect(extractSkills('Own the Go-to-market plan and go to market fast')).not.toContain('go');
    expect(extractSkills('Services in Go and Python')).toEqual(expect.arrayContaining(['go', 'python']));
  });
  it('does not read the English verb "go" as the Go language', () => {
    for (const text of [
      'where our AI roadmap needs to go next',
      "You're happy to actually go use v0 to build things",
      'Go beyond the obvious. Ready to go live?',
      'self-confident\n• Go-getter and solution-oriented personality',
      'Go-get-done, bias-for-action attitude',
      'Go-Live support and hypercare',
    ])
      expect(extractSkills(text)).not.toContain('go');
    for (const text of [
      'Golang microservices',
      'exceptional coding skills in Java or Go.',
      'Go, Rust or C++',
      'Go-based services',
    ])
      expect(extractSkills(text)).toContain('go');
  });
  it('recognises AI engineering skills', () => {
    expect(extractSkills('Built RAG agents with LangChain, OpenAI and Pinecone; fine-tuning via LoRA')).toEqual(
      expect.arrayContaining(['rag', 'langchain', 'openai', 'vector database', 'fine-tuning']),
    );
  });
});

describe('normalizeSkill', () => {
  it('canonicalizes user-typed skills', () => {
    expect(normalizeSkill(' ReactJS ')).toBe('react');
    expect(normalizeSkill('golang')).toBe('go');
    expect(normalizeSkill('Haskell')).toBe('haskell');
  });
});

describe('inferExperience', () => {
  it('reads seniority from the title first', () => {
    expect(inferExperience('Software Engineer Intern')).toBe('fresher');
    expect(inferExperience('Senior Backend Engineer', '1+ years')).toBe('0-1');
    expect(inferExperience('Senior Backend Engineer')).toBeNull();
    expect(inferExperience('Associate Engineer')).toBe('0-1');
  });
  it('falls back to years in the description', () => {
    expect(inferExperience('Backend Engineer', 'You have 3-5 years of experience')).toBe('3-5');
    expect(inferExperience('Backend Engineer', 'Experience: 3+ yrs')).toBe('3-5');
    expect(inferExperience('Backend Engineer', '2+ years of Python')).toBe('1-3');
    // The highest ask wins, and numbers that are not experience are skipped.
    expect(inferExperience('AI Engineer', '1+ years with LLMs.\n5+ years of software engineering')).toBe('3-5');
    expect(inferExperience('AI Engineer', 'Founded 12 years ago. Options vest over 4 years. 1+ years of Go')).toBe(
      '0-1',
    );
    expect(inferExperience('AI Engineer', 'Over the last 10 years we grew. Must be 18 years or older.')).toBeNull();
    expect(inferExperience('Backend Engineer', '6+ years')).toBe('5+');
    expect(inferExperience('Backend Engineer', 'no numbers here')).toBeNull();
  });
});

describe('inferWorkType', () => {
  it('prefers hybrid over remote when both appear', () => {
    expect(inferWorkType('Hybrid - Remote friendly')).toBe('hybrid');
    expect(inferWorkType('Remote, India')).toBe('remote');
    expect(inferWorkType('Bengaluru')).toBeNull();
  });
});

describe('parseSalaryRange', () => {
  it('parses currency, k-suffix and ranges', () => {
    expect(parseSalaryRange('$120K – $150K')).toEqual({ min: 120000, max: 150000, currency: 'USD', period: null });
    expect(parseSalaryRange('€75k–110k')).toEqual({ min: 75000, max: 110000, currency: 'EUR', period: null });
    expect(parseSalaryRange('12 LPA')).toEqual({ min: 1200000, max: null, currency: 'INR', period: 'year' });
    expect(parseSalaryRange(null)).toEqual({ min: null, max: null, currency: null, period: null });
  });
});

describe('toIso', () => {
  it('accepts epoch seconds, epoch ms and Recruitee-style strings', () => {
    expect(toIso(1_700_000_000)).toBe('2023-11-14T22:13:20.000Z');
    expect(toIso(1_700_000_000_000)).toBe('2023-11-14T22:13:20.000Z');
    expect(toIso('2026-09-07 12:04:00 UTC')).toBe('2026-09-07T12:04:00.000Z');
    expect(toIso('garbage')).toBeNull();
  });
});

describe('isRelevantTitle', () => {
  afterEach(() => {
    delete process.env.RADAR_TITLE_FILTER;
    delete process.env.RADAR_TITLE_KEYWORDS;
    delete process.env.RADAR_TITLE_EXCLUDE;
  });
  it('keeps tech roles and drops non-tech ones', () => {
    expect(isRelevantTitle('Senior Software Engineer')).toBe(true);
    expect(isRelevantTitle('Frontend Developer')).toBe(true);
    expect(isRelevantTitle('Copywriting Intern')).toBe(false);
    expect(isRelevantTitle('Video Editor Intern')).toBe(false);
    expect(isRelevantTitle('Account Executive')).toBe(false);
  });
  it('opens to every profession with RADAR_TITLE_FILTER=all, still without leadership', () => {
    process.env.RADAR_TITLE_FILTER = 'all';
    for (const title of ['Copywriting Intern', 'Account Executive', 'HR Generalist', 'Product Designer'])
      expect(isRelevantTitle(title)).toBe(true);
    expect(isRelevantTitle('Director, Engineering')).toBe(false);
    expect(isRelevantTitle('VP Sales')).toBe(false);
  });
  it('keeps the people who lead software teams, and product and program managers', () => {
    for (const title of [
      'Engineering Manager',
      'Senior Engineering Manager, Payments',
      'Senior Manager - Data Science',
      'Software Development Manager',
      'Director, Engineering - AI Studio',
      'Director of Engineering',
      'Head of Engineering',
      'Head of Data Science',
      'VP Engineering',
      'VP of Engineering',
      'Engineering Lead',
      'Product Manager - Data Platform',
      'Senior Technical Program Manager',
      'CTO',
    ])
      expect(isRelevantTitle(title), title).toBe(true);
    // Other trades, also when they stand beside a software word.
    for (const title of [
      'Sales Engineering Manager',
      'Head of Marketing',
      'Director of Sales, Data Platform',
      'Engineering Recruiting Manager',
      'Office Manager',
      'Restaurant Manager',
      'Head of People',
    ])
      expect(isRelevantTitle(title), title).toBe(false);
  });
  it('keeps titles outside software only for the roles some account chose', () => {
    const design = ['Product Designer', 'Senior UX Designer'];
    const others = ['Marketing Manager', 'Sales Operations Associate', 'Technical Recruiter', 'Accountant'];
    for (const title of [...design, ...others]) expect(isRelevantTitle(title), title).toBe(false);
    expect(setWantedRoles(['Software Engineer, Product Designer', null, 'Other'])).toEqual(['designer']);
    for (const title of design) expect(isRelevantTitle(title), title).toBe(true);
    for (const title of others) expect(isRelevantTitle(title), title).toBe(false);
    setWantedRoles(['Marketing', 'Operations, HR & Recruiting', 'Finance & Accounts']);
    for (const title of others) expect(isRelevantTitle(title), title).toBe(true);
    // A leadership title of another trade stays out, and software titles are as before.
    expect(isRelevantTitle('VP Marketing')).toBe(false);
    expect(isRelevantTitle('Backend Engineer')).toBe(true);
    setWantedRoles([]);
    for (const title of [...design, ...others]) expect(isRelevantTitle(title), title).toBe(false);
  });
  it('drops sales and other trades that only mention a tech word', () => {
    for (const title of ['Account Executive, AI Sales', 'Customer Success Engineer', 'Legal Counsel, AI'])
      expect(isRelevantTitle(title)).toBe(false);
    for (const title of ['Forward-Deployed AI Engineer', 'Payments Analyst', 'Staff Software Engineer'])
      expect(isRelevantTitle(title)).toBe(true);
    process.env.RADAR_TITLE_EXCLUDE = 'intern';
    expect(isRelevantTitle('Product Manager - Data Platform')).toBe(true);
    expect(isRelevantTitle('Data Intern')).toBe(false);
    delete process.env.RADAR_TITLE_EXCLUDE;
  });
  it('drops the engineers and analysts of other fields, and keeps a software role that works for one', () => {
    // Real titles of 2026-12-23, from Jobs by Workable and from company boards.
    for (const title of [
      'Underground Cable Engineer',
      'Duty Engineer',
      'Façade Project Engineer',
      'Senior Mechanical Design Engineer',
      'Electrical Engineer - Hazardous Area Classification Specialist',
      'Pipe Stress Engineer - VPI',
      'Senior Civil Engineer',
      'Steam Turbine Testing Engineer (Saudi Arabia)',
      'Procurement Engineer',
      'Senior Manufacturing Engineer',
      'Field Service Engineer - LV',
      'Senior US Tax Analyst',
      'Financial Analyst | Remote',
      'Strategic Finance Analyst',
      'URGENT: KYC Remediation Analyst - Immediate Start (Own UAE Visa Required)',
      // "Embedded" says software beside an engineer's title. Alone it is no keyword.
      'Embedded Finance Sales Manager',
    ])
      expect(isRelevantTitle(title), title).toBe(false);
    for (const title of [
      'Solutions Architect - Manufacturing',
      'Senior Analytics Engineer, Finance',
      'Sr Business Systems Analyst, Finance Systems',
      'Machine Learning Scientist, Structural Biology',
      'Software Engineer, Electrical Systems',
      'Firmware Engineer, Electrical Systems',
      'Embedded Systems Engineer (Mechanical Integration)',
      'Data Engineer - Supply Chain',
      'Site Reliability Engineer',
      'Capacity Planning Engineer',
      'Quality Engineer',
      'Lead Engineer',
      'Senior Network Engineer',
      'Simulation Engineer, Physics Calibration & Sim-to-Real Validation',
    ])
      expect(isRelevantTitle(title), title).toBe(true);
    // Keywords of your own name your field: a mechanical engineer's RADAR keeps mechanical engineers.
    process.env.RADAR_TITLE_KEYWORDS = 'engineer';
    expect(isRelevantTitle('Senior Mechanical Design Engineer')).toBe(true);
    delete process.env.RADAR_TITLE_KEYWORDS;
    process.env.RADAR_TITLE_FILTER = 'all';
    expect(isRelevantTitle('Senior Civil Engineer')).toBe(true);
  });
  it('can be turned off or customised by env', () => {
    process.env.RADAR_TITLE_FILTER = 'off';
    expect(isRelevantTitle('Account Executive')).toBe(true);
    delete process.env.RADAR_TITLE_FILTER;
    process.env.RADAR_TITLE_KEYWORDS = 'designer';
    expect(isRelevantTitle('Product Designer')).toBe(true);
    expect(isRelevantTitle('Software Engineer')).toBe(false);
  });
});

describe('jobKey', () => {
  it('matches one job across sources despite punctuation, case and company suffixes', () => {
    expect(jobKey('Acme, Inc.', 'Senior Engineer (Remote)')).toBe(jobKey('ACME', 'Senior Engineer - Remote'));
    expect(jobKey('Acme Pvt Ltd', 'Backend Engineer')).toBe('acme|backend engineer');
    expect(jobKey('Acme', 'Backend Engineer')).not.toBe(jobKey('Acme', 'Frontend Engineer'));
  });
});

describe('companyKey', () => {
  it('reads one company however it is spelled', async () => {
    const { companyKey, jobKey } = await import('./utils');
    expect(companyKey('Mistral.Ai')).toBe(companyKey('Mistral'));
    expect(companyKey('Baseten Labs')).toBe('baseten');
    expect(companyKey('TonicAI')).toBe(companyKey('Tonic.ai'));
    expect(companyKey('FirstWork')).toBe(companyKey('Firstwork'));
    expect(companyKey('AI')).toBe('ai');
    expect(companyKey('Stripe')).not.toBe(companyKey('Strip'));
    expect(jobKey('Baseten', 'Software Engineer, Core Platform (Agent Infra)')).toBe(
      jobKey('Baseten Labs', 'Software Engineer - Core Platform (Agent Infra)'),
    );
  });
});
