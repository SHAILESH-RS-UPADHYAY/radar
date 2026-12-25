import { describe, expect, it } from 'vitest';
import {
  SIM_CEIL,
  SIM_FLOOR,
  computeMatchScore,
  freshness,
  matchedRole,
  tooSeniorFor,
  vectorToScore,
  type MatchInput,
} from './matcher';

const base: MatchInput = {
  userSkills: ['React', 'TypeScript', 'node'],
  jobSkills: ['react', 'typescript', 'node.js', 'aws'],
  vectorSimilarity: SIM_FLOOR + 0.8 * (SIM_CEIL - SIM_FLOOR),
  isDreamCompany: false,
  companyCategory: 'MNC',
  userIsFresher: true,
  userExperienceYears: 0,
  jobExperience: null,
};

describe('vectorToScore', () => {
  it("stretches the model's similarity band onto 0–100 and clamps", () => {
    expect(vectorToScore(SIM_FLOOR)).toBe(0);
    expect(vectorToScore(SIM_CEIL)).toBe(100);
    expect(vectorToScore(SIM_FLOOR - 0.1)).toBe(0);
    expect(vectorToScore(0.99)).toBe(100);
    expect(vectorToScore((SIM_FLOOR + SIM_CEIL) / 2)).toBeCloseTo(50);
  });
});

describe('computeMatchScore', () => {
  it('lists senior roles above mid-level ones for someone eight years in, and changes nothing for a year in', () => {
    const at = (years: number, title: string, jobExperience: MatchInput['jobExperience']) =>
      computeMatchScore({
        ...base,
        vectorSimilarity: SIM_FLOOR + 0.5 * (SIM_CEIL - SIM_FLOOR),
        userIsFresher: false,
        userExperienceYears: years,
        jobTitle: title,
        jobExperience,
      });
    const plain = at(8, 'Backend Engineer', '3-5');
    const senior = at(8, 'Senior Backend Engineer', '5+');
    const staff = at(8, 'Staff Engineer', null);
    const mid = at(8, 'Backend Engineer', '1-3');
    expect(senior.score).toBe(plain.score + 6);
    expect(senior.reasoning).toContain('At your level');
    expect(staff.score).toBe(plain.score + 6);
    expect(mid.score).toBe(plain.score - 15);
    expect(mid.reasoning).toContain('Asks for 1–3 yrs');
    // Four years in: neither.
    expect(at(4, 'Backend Engineer', '1-3').score).toBe(at(4, 'Backend Engineer', '3-5').score);
    expect(at(4, 'Senior Backend Engineer', '3-5').reasoning).not.toContain('At your level');
  });
  it('normalizes skill spellings before comparing', () => {
    const r = computeMatchScore(base);
    expect(r.matchingSkills).toEqual(['react', 'typescript', 'node.js']);
    expect(r.missingSkills).toEqual(['aws']);
  });

  it('penalizes senior roles for freshers', () => {
    const open = computeMatchScore(base).score;
    const senior = computeMatchScore({ ...base, jobExperience: '5+' });
    expect(senior.score).toBe(open - 40);
    expect(senior.reasoning).toContain('Senior role');
  });

  it('boosts entry-level roles for freshers', () => {
    expect(computeMatchScore({ ...base, jobExperience: 'fresher' }).score).toBe(computeMatchScore(base).score + 5);
  });

  it('applies location fit', () => {
    const cities = ['Bangalore'];
    const inCity = computeMatchScore({ ...base, userCities: cities, jobLocation: 'Bengaluru, Karnataka, IND' });
    const remote = computeMatchScore({ ...base, userCities: cities, jobLocation: 'Remote', jobWorkType: 'remote' });
    const elsewhere = computeMatchScore({ ...base, userCities: cities, jobLocation: 'Madrid, Spain' });
    const neutral = computeMatchScore(base).score;
    expect(inCity.score).toBe(neutral + 5);
    expect(inCity.reasoning).toContain('In Bangalore');
    // The place is named properly however it was typed in Preferences ("In bengaluru" stood on a card).
    const typed = (place: string, jobLocation: string) =>
      computeMatchScore({ ...base, userCities: [place], jobLocation }).reasoning;
    expect(typed('bengaluru', 'bengaluru, , India')).toContain('In Bangalore');
    expect(typed('india', 'Pune, India')).toContain('In India');
    expect(typed('uk', 'London, United Kingdom')).toContain('In UK');
    expect(typed('navi mumbai', 'Navi Mumbai')).toContain('In Mumbai');
    expect(typed('goa', 'Panaji, Goa')).toContain('In Goa');
    expect(remote.score).toBe(neutral - 10);
    expect(elsewhere.score).toBe(neutral - 25);
  });

  it('treats Remote as a wanted location', () => {
    const r = computeMatchScore({ ...base, userCities: ['Remote'], jobLocation: 'Remote (Worldwide)' });
    expect(r.score).toBe(computeMatchScore(base).score + 3);
  });

  it('does not rank a job that lists no skills above an equally similar job you partly match', () => {
    const copywriter = computeMatchScore({ ...base, jobSkills: [] });
    const engineer = computeMatchScore({ ...base, jobSkills: ['react', 'python', 'go', 'rust'] });
    expect(copywriter.score).toBe(Math.round(vectorToScore(base.vectorSimilarity!)));
    expect(copywriter.reasoning).not.toContain('listed skills');
    expect(engineer.matchingSkills).toEqual(['react']);
    // Without skills on the profile, only similarity counts.
    expect(computeMatchScore({ ...base, userSkills: [] }).score).toBe(copywriter.score);
  });

  it('boosts titles that match a target role, ignoring seniority words', () => {
    const roles = ['AI Engineer', 'Software Engineer'];
    // Seniority words do not stop the title match (the senior-title markdown has its own test).
    const hit = computeMatchScore({ ...base, targetRoles: roles, jobTitle: 'Junior Software Engineer II, Payments' });
    expect(hit.score).toBe(computeMatchScore(base).score + 10);
    expect(hit.reasoning).toContain('Title matches Software Engineer');
    expect(matchedRole(roles, 'AI/ML Engineer')).toBe('AI Engineer');
    expect(matchedRole(roles, 'Account Executive')).toBeNull();
    expect(matchedRole(['AI Product Engineer'], 'Product Engineer, AI')).toBe('AI Product Engineer');
  });

  it('keeps the score within 0–100 and assigns sections', () => {
    expect(
      computeMatchScore({
        ...base,
        vectorSimilarity: 0.1,
        jobExperience: '5+',
        userCities: ['Pune'],
        jobLocation: 'Tokyo',
      }).score,
    ).toBe(0);
    expect(computeMatchScore({ ...base, isDreamCompany: true }).section).toBe('dream');
    expect(computeMatchScore({ ...base, companyCategory: 'Startup' }).section).toBe('startup');
    expect(computeMatchScore({ ...base, companyCategory: 'Startup' }).score).toBe(computeMatchScore(base).score + 6);
    expect(computeMatchScore(base).section).toBe('recommended');
  });

  it('lifts fresh postings, fades stale ones, and ignores unknown dates', () => {
    const now = Date.parse('2026-09-30T12:00:00Z');
    const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
    const open = computeMatchScore(base).score;
    expect(computeMatchScore({ ...base, postedAt: at(2), now }).score).toBe(open + 5);
    expect(computeMatchScore({ ...base, postedAt: at(20), now }).score).toBe(open);
    expect(computeMatchScore({ ...base, postedAt: at(60), now }).score).toBe(open - 5);
    expect(computeMatchScore({ ...base, postedAt: at(120), now }).score).toBe(open - 10);
    expect(computeMatchScore({ ...base, postedAt: 'not a date', now }).score).toBe(open);
    expect(freshness(at(0), now).note).toBe('Posted today');
    expect(computeMatchScore({ ...base, postedAt: at(3), now }).reasoning).toContain('Posted 3d ago');
  });

  it('flags roles that ask for clearly more experience, so they are never auto-vaulted', () => {
    expect(
      computeMatchScore({ ...base, jobExperience: '5+', userIsFresher: false, userExperienceYears: 3 }).tooSenior,
    ).toBe(true);
    expect(
      computeMatchScore({ ...base, jobExperience: '3-5', userIsFresher: false, userExperienceYears: 3 }).tooSenior,
    ).toBe(false);
    expect(computeMatchScore({ ...base, jobExperience: '1-3' }).tooSenior).toBe(false);
  });
});

describe('thin evidence and senior titles', () => {
  const base = {
    userSkills: ['ai agents', 'python'],
    vectorSimilarity: 0.45,
    isDreamCompany: false,
    companyCategory: 'Mnc',
    userIsFresher: false,
    userExperienceYears: 1,
    jobExperience: null,
    userCities: [],
    jobLocation: null,
    jobWorkType: null,
    targetRoles: [],
    jobTitle: 'Analyst',
    postedAt: null,
  };
  it('does not let one listed skill decide a match', () => {
    const one = computeMatchScore({ ...base, jobSkills: ['ai agents'] } as never).score;
    const three = computeMatchScore({ ...base, jobSkills: ['ai agents', 'python', 'python3'] } as never).score;
    expect(one).toBeLessThan(three);
  });
  it('marks down a senior title when the posting states no years', () => {
    const plain = computeMatchScore({ ...base, jobSkills: [], jobTitle: 'AI Engineer' } as never);
    const lead = computeMatchScore({ ...base, jobSkills: [], jobTitle: 'Lead AI Engineer' } as never);
    expect(plain.score - lead.score).toBe(25);
  });
});

describe('seniority after the cap', () => {
  it('keeps a senior title off the top for someone with one year, whatever the bonuses', () => {
    const strong = {
      userSkills: ['python'],
      jobSkills: [],
      vectorSimilarity: SIM_CEIL,
      isDreamCompany: false,
      companyCategory: 'Startup',
      userIsFresher: false,
      userExperienceYears: 1,
      jobExperience: null,
      userCities: [],
      jobLocation: null,
      jobWorkType: null,
      targetRoles: ['Full Stack Engineer'],
      postedAt: null,
    };
    const senior = computeMatchScore({ ...strong, jobTitle: 'Senior Full Stack Engineer' } as never);
    expect(senior.score).toBe(75);
    expect(senior.tooSenior).toBe(true);
    expect(computeMatchScore({ ...strong, jobTitle: 'Staff Full Stack Engineer' } as never).score).toBe(60);
    const plain = computeMatchScore({ ...strong, jobTitle: 'Full Stack Engineer' } as never);
    expect(plain.score).toBe(100);
    expect(plain.tooSenior).toBe(false);
  });
});

describe('senior levels in the title', () => {
  it('reads III, IV and L4 as senior when the JD states no years', () => {
    expect(tooSeniorFor(null, 1, 'AI Engineer III - Core Technologies')).toBe(true);
    // Whoever leads a team: out under six years, whatever years the posting states.
    for (const title of ['Engineering Manager', 'Head of Data', 'Director of Engineering', 'VP Engineering', 'CTO']) {
      expect(tooSeniorFor('3-5', 5, title), title).toBe(true);
      expect(tooSeniorFor('5+', 9, title), title).toBe(false);
      expect(tooSeniorFor(null, 9, title), title).toBe(false);
    }
    expect(tooSeniorFor('1-3', 3, 'Product Manager')).toBe(false);
    expect(tooSeniorFor(null, 1, 'Manager of nothing in particular')).toBe(false);
    expect(tooSeniorFor(null, 1, 'FORWARD DEPLOYED ENGINEER L4')).toBe(true);
    expect(tooSeniorFor(null, 1, 'AI Engineer II')).toBe(false);
    expect(tooSeniorFor(null, 1, 'AI PLATFORM ENGINEER L1')).toBe(false);
    expect(tooSeniorFor(null, 4, 'AI Engineer III')).toBe(false);
  });
});

describe('matchedRole: onboarding presets against real titles', () => {
  it('reads a slash as "either"', () => {
    for (const title of ['ML Engineer', 'Senior AI Engineer', 'Machine Learning Engineer II', 'Applied AI Engineer'])
      expect(matchedRole(['AI / ML Engineer'], title), title).toBe('AI / ML Engineer');
    expect(matchedRole(['DevOps / SRE'], 'DevOps Engineer')).toBe('DevOps / SRE');
    expect(matchedRole(['DevOps / SRE'], 'Site Reliability Engineer')).toBe('DevOps / SRE');
    expect(matchedRole(['QA / Test Engineer'], 'QA Engineer')).toBe('QA / Test Engineer');
    expect(matchedRole(['QA / Test Engineer'], 'Software Test Engineer')).toBe('QA / Test Engineer');
    expect(matchedRole(['UI / UX Designer'], 'Senior UX Designer')).toBe('UI / UX Designer');
    expect(matchedRole(['HR & Recruiting'], 'HR Manager')).toBe('HR & Recruiting');
  });

  it('treats one role spelled two ways as the same role', () => {
    expect(matchedRole(['Fullstack Engineer'], 'Senior Full Stack Engineer')).toBe('Fullstack Engineer');
    expect(matchedRole(['Fullstack Engineer'], 'Full-Stack Developer')).toBe('Fullstack Engineer');
    expect(matchedRole(['Frontend Engineer'], 'Front End Developer (React)')).toBe('Frontend Engineer');
    expect(matchedRole(['Backend Engineer'], 'Back-end Engineer, Payments')).toBe('Backend Engineer');
    expect(matchedRole(['Software Engineer'], 'Software Developer')).toBe('Software Engineer');
    expect(matchedRole(['Full Stack Developer'], 'Fullstack Engineer')).toBe('Full Stack Developer');
  });

  it('still tells different roles apart', () => {
    expect(matchedRole(['AI / ML Engineer'], 'Sales Engineer')).toBeNull();
    expect(matchedRole(['Frontend Engineer'], 'Backend Engineer')).toBeNull();
    expect(matchedRole(['Data Scientist'], 'Data Engineer')).toBeNull();
    expect(matchedRole(['Product Manager'], 'Engineering Manager')).toBeNull();
    expect(matchedRole(['DevOps / SRE'], 'Software Engineer')).toBeNull();
  });
});

describe('seniority works both ways', () => {
  const senior: MatchInput = { ...base, userIsFresher: false, userExperienceYears: 7 };

  it('pushes internships and entry-level roles down for someone years past them', () => {
    const plain = computeMatchScore({ ...senior, jobTitle: 'Software Engineer' });
    for (const job of [
      { jobTitle: 'Software Engineering Intern' },
      { jobTitle: 'Junior Backend Developer' },
      { jobTitle: 'Graduate Engineer Trainee' },
      { jobTitle: 'Software Engineer', jobExperience: 'fresher' },
      { jobTitle: 'Software Engineer', jobExperience: '0-1' },
    ]) {
      const r = computeMatchScore({ ...senior, ...job });
      expect(plain.score - r.score, JSON.stringify(job)).toBeGreaterThanOrEqual(25);
      expect(r.score).toBeLessThan(80);
      expect(r.reasoning).toContain('Entry-level role');
    }
  });

  it('lifts senior roles a little for a senior, and leaves entry roles alone for a fresher', () => {
    const plain = computeMatchScore({ ...senior, jobTitle: 'Software Engineer' });
    expect(computeMatchScore({ ...senior, jobTitle: 'Senior Software Engineer', jobExperience: '5+' }).score).toBe(
      plain.score + 6,
    );
    expect(computeMatchScore({ ...senior, jobTitle: 'Staff Engineer' }).score).toBe(plain.score + 6);
    const fresher = computeMatchScore({ ...base, jobTitle: 'Software Engineering Intern', jobExperience: 'fresher' });
    expect(fresher.reasoning).toContain('Entry-level friendly');
    expect(fresher.reasoning).not.toContain('Entry-level role');
  });
});
