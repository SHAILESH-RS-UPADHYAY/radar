import { describe, expect, it } from 'vitest';
import { bucketMin, bucketOf, overMax, requiredYears, seniorTitle } from './experience';

// [what it shows, title, JD snippet, the fewest years the job requires]
const CASES: [string, string, string, number | null][] = [
  ['a 0-2 range', 'Backend Engineer', 'We are hiring engineers with 0-2 years of experience building REST APIs.', 0],
  ['1+ years', 'Data Analyst', '• 1+ years of hands-on experience with SQL and Python', 1],
  ['2-4 yrs', 'Frontend Developer', 'Experience: 2-4 yrs\nSkills: React, TypeScript, Redux', 2],
  ['minimum 3 years', 'Java Developer', 'Minimum 3 years of experience in Java and Spring Boot.', 3],
  ['3+ years of experience', 'ML Engineer', 'What you bring\n• 3+ years of experience shipping ML models', 3],
  ['a fresher post', 'Software Developer', 'Freshers are welcome to apply. Strong DSA fundamentals.', 0],
  [
    'entry level in the JD',
    'Software Engineer',
    'This is an entry-level role for engineers early in their careers.',
    0,
  ],
  ['new grads', 'Software Engineer', 'We are hiring new grads from the 2026 batch for our Bangalore office.', 0],
  ['a junior title', 'Junior Python Developer', 'Build internal tools with Django and Postgres.', 0],
  ['an intern title', 'AI Intern', 'Work with our research team on LLM evaluation for 6 months.', 0],
  ['Indian 0-1 yr exp', 'Python Developer', 'Job Title: Python Developer | Exp: 0-1 yr exp | Location: Pune', 0],
  [
    'Indian 0 - 2 Yrs',
    'Associate Software Engineer',
    'Experience: 0 - 2 Yrs\nCTC: 4-6 LPA\nNotice period: Immediate',
    0,
  ],
  [
    '2 to 5 years',
    'Data Engineer',
    'Candidates with 2 to 5 years of experience in data pipelines (Airflow, Spark).',
    2,
  ],
  [
    '5+ years preferred but not required',
    'AI Engineer',
    'Requirements\n• Strong Python\n• 5+ years preferred but not required',
    null,
  ],
  ['a 2-5 range keeps its low end', 'Backend Engineer', 'You have 2-5 years of backend development experience.', 2],
  [
    'a years ask in a nice-to-have list',
    'Software Engineer',
    'Requirements:\n• 1+ year building APIs\n• Git and Linux\nNice to have:\n• Experience with Python for 3 years\n• Kubernetes',
    1,
  ],
  [
    'preferred qualifications under their own heading',
    'Software Engineer',
    'Minimum qualifications:\n• Bachelor’s degree or equivalent practical experience.\n• 1 year of experience with software development in one or more programming languages.\nPreferred qualifications:\n• Master’s degree in Computer Science.\n• 3 years of experience with data structures or algorithms.',
    1,
  ],
  [
    'bonus points',
    'Full Stack Engineer',
    'You know React and Node well. Bonus points if you have 4+ years with Rust.',
    null,
  ],
  ['the highest ask across lines', 'AI Engineer', '• 1+ years with LLMs\n• 5+ years of software engineering', 5],
  ['required and preferred in one sentence', 'Backend Engineer', '2+ years of Python required, 5+ years preferred.', 2],
  ['the company’s age', 'Go Developer', 'Founded 25 years ago, we serve 10M users. You need 2 years of Go.', 2],
  ['an age limit', 'Support Engineer', 'You must be 18 years or older to apply. Rotational shifts.', null],
  ['company growth', 'Engineer', 'We grew 3x over the past 5 years. 1 year of Python.', 1],
  ['vesting', 'Engineer', 'Options vest over 4 years with a 1 year cliff. 1+ years of Go.', 1],
  ['at least', 'DevOps Engineer', 'At least 3 years of professional experience with Kubernetes and Terraform.', 3],
  [
    'freshers need not apply, with years',
    'Golang Developer',
    'Freshers need not apply. Looking for 3+ yrs in Golang.',
    3,
  ],
  ['a refusal is not a fresher post', 'Golang Developer', 'Freshers need not apply.', null],
  ['a parenthetical preference', 'Platform Engineer', '3+ years of experience (5+ preferred) running Kubernetes.', 3],
  [
    'essential and desirable',
    'Software Developer',
    'Essential:\n• 1+ years of commercial experience\nDesirable:\n• 3+ years with AWS',
    1,
  ],
  ['ideally', 'Product Engineer', 'Ideally 4+ years in a similar role, but we care more about what you built.', null],
  ['a plus', 'Data Engineer', 'Experience with Spark (2+ years) is a plus.', null],
  [
    'preferably names the domain, not the years',
    'Backend Engineer',
    '3+ years of backend experience, preferably in fintech.',
    3,
  ],
  ['up to', 'Support Engineer', 'Up to 2 years of experience in customer support.', 0],
  ['a degree’s length', 'Software Engineer', 'A 4 year degree in Computer Science or a related field.', null],
  [
    'a long range',
    'Forward Deployed Engineer',
    'Hands-on 1+ year with LLMs. You bring 10-15 years of experience in delivery.',
    10,
  ],
  [
    'a nice-to-have section ends at the next heading',
    'Engineer',
    'Nice to have:\n• Docker\nWhat you will need:\n• 4+ years of Java',
    4,
  ],
  ['nothing stated', 'Founding Engineer', 'Join us as our first engineer and own the stack end to end.', null],
  ['3 or more years', 'QA Engineer', 'You have 3 or more years of test automation experience.', 3],
  [
    'a preferred degree is not a heading',
    'Java Developer',
    'Requirements\nBachelor’s degree preferred\n5+ years of experience in Java',
    5,
  ],
  [
    'one paragraph per line',
    'Java Developer',
    'Requirements\n\nBachelor’s degree preferred\n\n5+ years of experience in Java',
    5,
  ],
  [
    'a degree that is not required',
    'Engineer',
    'A degree is not required, but 3+ years of professional experience is.',
    3,
  ],
  [
    'total and relevant experience',
    'Engineer',
    'Total experience: 4-6 years. Relevant experience: 2+ years in React.',
    4,
  ],
  ['years in words', 'Analyst', 'At least two years of experience in analytics.', 2],
  ['words with a figure', 'Engineer', 'Minimum of three (3) years of relevant experience.', 3],
  ['a range in words', 'Engineer', 'Three to five years of software development experience.', 3],
  ['a decimal', 'Engineer', '1.5 years of experience with React', 1],
  ['months to years', 'Support Engineer', '6 months to 2 years of experience in support.', 0],
  ['fresher to 2 years', 'Developer', 'Experience: Fresher to 2 years', 0],
  ['a service bond', 'Software Engineer', 'Freshers can apply. Service bond of 2 years applies.', 0],
  ['a contract length', 'PHP Developer', 'Contract duration: 1 year, extendable. 3+ years of PHP.', 3],
  ['an age band', 'Engineer', 'Age limit: 21 to 28 years. Good communication.', null],
  ['a degree’s length in brackets', 'Engineer', 'B.Tech (4 years) in CS or IT. Strong in DSA.', null],
  [
    'the company’s track record',
    'Engineer',
    'With over 15 years of experience, we build software for banks. You know React.',
    null,
  ],
  [
    'how long the company has run',
    'Engineer',
    'We have been building payments software for 8 years. 1+ years of Node.',
    1,
  ],
  ['a minimum and a maximum', 'Engineer', 'Experience: minimum 1 year, maximum 3 years.', 1],
];

// One line each: a degree, a contract or a wish beside the years, and whose it is.
const LINES: [string, number | null][] = [
  // The degree or contract is another ask, or names the work.
  ["5+ years of experience with a Bachelor's degree in CS.", 5],
  ['5+ years of experience and a degree in computer science', 5],
  ['7+ years of program management experience', 7],
  ['5+ years of program management', 5],
  ['5+ years in a program manager role', 5],
  ['5+ years in business development', 5],
  ['3+ years of experience with contract testing (Pact)', 3],
  ['B.Tech, 6-8 years of experience', 6],
  ['B.Tech - 3-5 years', 3],
  ["Bachelor's degree, 5+ years of experience in software", 5],
  ["Bachelor's degree &amp; 5+ years of experience", 5],
  ['Location: Remote, Contract, 5+ years of Java', 5],
  // It is the degree's or the contract's own length.
  ['4 year degree or equivalent experience', null],
  ["4 years Bachelor's degree in CS", null],
  ['Must have completed 3 years of a degree program', null],
  ['B.Tech (4 years)', null],
  ['MBA (2 years) from a known institute', null],
  ['This is a 3 years contract role.', null],
  ['Contract: 3 years', null],
  ['3 years commitment required', null],
  ['20 years of excellence in education', null],
  ['Over 15 years in business.', null],
  ['Must be 18+ years old', null],
  // The wish is about something else.
  ['5+ years of experience in Python, Go preferred', 5],
  ['5+ years of software engineering experience, fintech experience is a plus', 5],
  ['5+ years experience, AWS certification an advantage', 5],
  ['5+ years of experience and AWS knowledge is a plus', 5],
  ['5+ years of hands-on experience (AWS or GCP preferred)', 5],
  ['5+ years of experience with AWS (preferred) and Docker', 5],
  ['5+ years of experience - AWS preferred', 5],
  ['5+ years experience required with AWS preferred', 5],
  ['3+ years of experience, ideally building payment systems', 3],
  ['3 years of relevant experience with a strong preference for fintech', 3],
  ['BS/MS in Computer Science (MS preferred), 5+ years of industry experience', 5],
  ["Master's degree preferred, 5+ years of software engineering experience", 5],
  ['Joining bonus, 5+ years of experience', 5],
  ['Role: SDE | Experience: 3-5 years | Preferred Location: Pune', 3],
  ['Preferred Location - Bangalore, Experience - 4 to 8 years', 4],
  // On Indian boards this heads the real requirements.
  ['Role & responsibilities\nBuild APIs\nPreferred candidate profile\n• 5+ years of experience in Java', 5],
  ['Preferred candidate profile: 5+ years of experience in Java', 5],
  ['Preferred Location: Pune\n5+ years of Java', 5],
  ['We’d love to hear from you if you have:\n• 5+ years of engineering experience', 5],
  ['At least 5 years in sales, preferably (not mandatory) in fintech', 5],
  ['We’d love 5+ years of experience', null],
  ['Preferred Qualification: B.Tech/MCA\nExperience: 3-5 Years', 3],
  ['Nice to have:\n• Docker\nExperience: 3-5 years', 3],
  // The wish is about the years.
  ['Ideally, you have 5+ years of experience', null],
  ['We prefer candidates with 5+ years of experience', null],
  ['Nice to have: AWS, 5+ years of Python', null],
  ['Preferred: 3+ years of Go, 5+ years of Rust', null],
  ['Java is a must, nice to have: 5+ years of Go', null],
  ['3+ years of Java, nice to have: 5+ years of Go', 3],
  ['Preferred qualifications: at least 5 years of Java', null],
  ['3+ years of experience with React preferred', null],
  ['5+ years of experience (preferred)', null],
  ['5+ years of experience, preferred but not required', null],
  ['5+ years of experience is nice to have', null],
  ['Preferred 5 years, minimum 3 years of Java', 3],
  ['3+ years of Java (preferred 5 years)', 3],
];

describe('requiredYears', () => {
  it.each(LINES)('tells whose the degree or the wish is: %s', (jd, min) => {
    expect(requiredYears('Software Engineer', jd).min).toBe(min);
  });

  it.each(CASES)('reads %s', (_, title, jd, min) => {
    expect(requiredYears(title, jd).min).toBe(min);
  });

  it('keeps the ask as written, tidied', () => {
    const text = (title: string, jd: string) => requiredYears(title, jd).text;
    expect(text('Engineer', 'You have 3 to 5 years of experience')).toBe('3–5 yrs');
    expect(text('Engineer', '<li>2+ years with React</li>')).toBe('2+ yrs');
    expect(text('Engineer', 'at least 1 year building APIs')).toBe('1 yr');
    expect(text('Engineer', 'Minimum 3 years of Java')).toBe('3 yrs');
    expect(text('Engineer', 'Exp: 0-1 yr exp')).toBe('0–1 yrs');
    expect(text('Engineer', 'Up to 2 years of experience')).toBe('0–2 yrs');
    expect(text('Engineer', '3 or more years of testing')).toBe('3+ yrs');
    expect(text('Engineer', '1.5 years of React')).toBe('1.5 yrs');
    expect(text('Engineer', 'Minimum of three (3) years of Java')).toBe('3 yrs');
    expect(text('Engineer', 'Fresher to 2 years')).toBe('0–2 yrs');
    expect(text('Software Intern', 'Great team')).toBe('Fresher');
    expect(text('Engineer', 'Freshers can apply')).toBe('Fresher');
    expect(text('Junior Engineer', 'Great team')).toBe('0–1 yrs');
    expect(text('Engineer', 'Great team')).toBeNull();
  });

  it('reads HTML as lines, so a nice-to-have list in a JD with tags stays apart', () => {
    const jd =
      '<p><strong>Must have</strong></p><ul><li>1+ years of Go</li></ul><p><strong>Nice to have</strong></p><ul><li>4+ years of Rust</li></ul>';
    expect(requiredYears('Engineer', jd).min).toBe(1);
  });

  it('lets the JD’s years beat a junior title, never an intern one', () => {
    expect(requiredYears('Junior Developer', '3+ years of Java required').min).toBe(3);
    expect(requiredYears('Software Engineering Intern', '3+ years of coding in college').min).toBe(0);
  });
});

describe('seniorTitle', () => {
  it('knows the senior words', () => {
    for (const t of [
      'Senior Software Engineer',
      'Sr. Backend Developer',
      'Sr Data Engineer',
      'Lead ML Engineer',
      'Tech Lead - Payments',
      'Team Leader, QA',
      'Staff Engineer',
      'Principal Engineer',
      'Engineering Manager',
      'Head of AI',
      'Director of Engineering',
      'Solutions Architect',
      'VP Engineering',
      'Chief Technology Officer',
      'Software Engineer III',
      'ML Engineer L5',
    ])
      expect(seniorTitle(t), t).toBe(true);
  });

  it('keeps Founding Engineer, Member of Technical Staff and look-alike words', () => {
    for (const t of [
      'Founding Engineer',
      'Member of Technical Staff',
      'Member of the Technical Staff, Applied AI',
      'Software Engineer',
      'Leadership Development Program',
      'Staffing Coordinator',
      'Headless CMS Developer',
      'Software Architecture Intern',
      'Management Trainee',
      'Software Engineer II',
      'SDE-2',
    ])
      expect(seniorTitle(t), t).toBe(false);
  });
});

describe('overMax: the rule for roles asking at most N years', () => {
  it('keeps 2 years or less and drops 3 or more', () => {
    expect(overMax('Backend Engineer', 0, 2)).toBeNull();
    expect(overMax('Backend Engineer', 2, 2)).toBeNull();
    expect(overMax('Backend Engineer', 3, 2)).toBe('years');
    expect(overMax('Backend Engineer', 10, 2)).toBe('years');
  });

  it('drops a senior title whatever the JD says, and keeps the two AI-lab titles', () => {
    expect(overMax('Senior Backend Engineer', 1, 2)).toBe('title');
    expect(overMax('Staff Engineer', null, 2)).toBe('title');
    expect(overMax('Founding Engineer', null, 2)).toBeNull();
    expect(overMax('Member of Technical Staff', null, 2)).toBeNull();
  });

  it('keeps a job that states no years (the caller tags it "exp not stated")', () => {
    expect(overMax('AI Engineer', null, 2)).toBeNull();
  });

  it('lets a 5-year maximum keep Senior titles', () => {
    expect(overMax('Senior Engineer', 5, 5)).toBeNull();
    expect(overMax('Senior Engineer', 6, 5)).toBe('years');
  });
});

describe('bucketMin', () => {
  it('turns the stored bucket into the fewest years bucketOf puts in it', () => {
    // Its 1-3 holds asks of 2 only, its 5+ asks of 6 and up: with 1 and 5 here, a 1-year maximum let 2 years through.
    for (const y of [0, 1, 2, 3, 4, 5, 6, 12])
      for (const max of [1, 2, 5])
        expect((bucketMin(bucketOf({ min: y, text: y + ' yrs' })) ?? 99) > max, `${y} at most ${max}`).toBe(y > max);
    expect(bucketMin('fresher')).toBe(0);
    expect(bucketMin('0-1')).toBe(0);
    expect(bucketMin('1-3')).toBe(2);
    expect(bucketMin('3-5')).toBe(3);
    expect(bucketMin('5+')).toBe(6);
    expect(bucketMin(null)).toBeNull();
    expect(bucketMin('junk')).toBeNull();
  });
});
