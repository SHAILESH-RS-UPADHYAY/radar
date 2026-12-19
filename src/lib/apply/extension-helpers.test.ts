import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { noAiRule } from './answers';

// The extension's own helpers (extension/preflight.js), run as the extension runs them.
type Clock = {
  left: (t?: number) => number;
  held: () => boolean;
  hold: (t?: number) => void;
  resume: (t?: number) => void;
};
type Helpers = {
  localPhone: (p: string) => string;
  namesPlace: (option: string, city: string) => boolean;
  dateSection: (label: string, before: string[]) => string;
  matchingChoices: (options: string[], values: string[]) => string[];
  fileName: (name: string, kind: 'resume' | 'cover') => string;
  fuseClock: (ms: number, now?: number) => Clock;
  yearsAsked: (text: string) => number | null;
  asksVideo: (label: string) => boolean;
  wantsVideoFile: (label: string, near?: string) => boolean;
  followUp: (label: string) => string;
  bareNumber: (text: string) => string;
  noAiRule: (text: string) => string;
  notConsent: (label: string) => boolean;
  aiConsent: (label: string) => boolean;
  startDay: (now?: Date) => Date;
};
let h: Helpers;
beforeAll(() => {
  new Function(readFileSync(path.join(process.cwd(), 'extension/preflight.js'), 'utf8'))();
  h = (globalThis as unknown as { radarPreflight: Helpers }).radarPreflight;
});

describe('phone beside a country-code picker', () => {
  it('drops the code', () => {
    expect(h.localPhone('+919792263924')).toBe('9792263924');
    expect(h.localPhone('+91 97922 63924')).toBe('9792263924');
    expect(h.localPhone('919792263924')).toBe('9792263924');
    expect(h.localPhone('9792263924')).toBe('9792263924');
  });
});

describe('city picker', () => {
  it('takes a suggestion naming the city as a whole word', () => {
    expect(h.namesPlace('Chandigarh, Chandigarh, India', 'Chandigarh, India')).toBe(true);
    expect(h.namesPlace('Chandigarh University', 'Chandigarh')).toBe(true);
    expect(h.namesPlace('Chandigarhpur', 'Chandigarh')).toBe(false);
    expect(h.namesPlace('New York', 'Chandigarh, India')).toBe(false);
  });
});

describe('a bare start or end date', () => {
  it('belongs to the nearest school or job above it', () => {
    const school = ['Start date month', 'Discipline', 'Degree', 'School', 'Email'];
    expect(h.dateSection('Start date year', school)).toBe('Education: ');
    expect(h.dateSection('End date', ['Title', 'Company name', ...school])).toBe('Employment: ');
    expect(h.dateSection('Start date', ['Phone', 'Email'])).toBe('');
    expect(h.dateSection('Earliest start date', school)).toBe('');
  });
});

describe('checkbox groups', () => {
  it('ticks only the skills that are named', () => {
    const options = ['React', 'Node.js / Express', 'Go', 'Google Cloud', 'Python', 'Kubernetes'];
    expect(h.matchingChoices(options, ['React.js', 'Node.js', 'Python', 'GCP'])).toEqual([
      'React',
      'Node.js / Express',
      'Python',
    ]);
    expect(h.matchingChoices(options, ['Google'])).toEqual(['Google Cloud']);
  });
});

describe('file names', () => {
  it('has no stray spaces', () => {
    expect(h.fileName('Shailesh Upadhyay', 'resume')).toBe('Shailesh_Upadhyay_Resume.pdf');
    expect(h.fileName(' Shailesh  Upadhyay ', 'cover')).toBe('Shailesh_Upadhyay_Cover_Letter.pdf');
  });
});

describe('fuse clock', () => {
  it('runs on wall-clock time and stops only on hold', () => {
    const c = h.fuseClock(60_000, 0);
    expect(c.left(10_000)).toBe(50_000); // a hidden tab that ticked once still sees the true time
    c.hold(20_000);
    expect(c.left(45_000)).toBe(40_000);
    c.resume(45_000);
    expect(c.left(55_000)).toBe(30_000);
    expect(c.left(200_000)).toBe(0);
  });
});

describe('the years a JD on the page asks for', () => {
  it('takes the most years next to "experience"', () => {
    expect(h.yearsAsked('1+ year of LLM work. 10-15 years of experience in delivery.')).toBe(10);
    expect(h.yearsAsked('Experience: 3+ years')).toBe(3);
    expect(h.yearsAsked('0-1 years of experience')).toBe(0);
  });
  it('skips ages, company history and numbers away from "experience"', () => {
    expect(h.yearsAsked('You must be 18 years old')).toBeNull();
    expect(h.yearsAsked('Founded 12 years ago, we ship every week')).toBeNull();
    expect(h.yearsAsked('Our experience over the past 5 years')).toBeNull();
    expect(h.yearsAsked('Great team in Mohali')).toBeNull();
  });
});

describe('a question that wants a recorded video', () => {
  it('flags a recording, not a question about video work', () => {
    expect(h.asksVideo('Please record a 1-2 minute video introducing yourself')).toBe(true);
    expect(h.asksVideo('Upload a short video about why you want this role')).toBe(true);
    expect(h.asksVideo('Video introduction')).toBe(true);
    expect(h.asksVideo('Have you worked on video upload pipelines?')).toBe(false);
    expect(h.asksVideo('Years of experience with video streaming')).toBe(false);
  });
  it('reads an upload by its label and the text beside it, and never takes a resume for a video', () => {
    for (const label of ['Resume', 'CV', 'Resume/CV', 'Résumé']) expect(h.wantsVideoFile(label)).toBe(false);
    expect(h.wantsVideoFile('Resume', 'Drop a file or record one')).toBe(false);
    expect(h.wantsVideoFile('Intro video')).toBe(true);
    expect(h.wantsVideoFile('Video resume')).toBe(true);
    expect(h.wantsVideoFile('Upload', 'A 2 minute Loom about a project')).toBe(true);
    expect(h.wantsVideoFile('Portfolio')).toBe(false);
  });
});

describe('a follow-up question', () => {
  it('names the answer it waits for', () => {
    expect(h.followUp('If yes, please provide details')).toBe('yes');
    expect(h.followUp('If so, when?')).toBe('yes');
    expect(h.followUp('If "Yes", who do you know?')).toBe('yes');
    expect(h.followUp('*If the answer to the above question is "Yes," whom do you know?')).toBe('yes');
    expect(h.followUp('Please provide details if you answered yes')).toBe('yes');
    expect(h.followUp('If no, please explain')).toBe('no');
    expect(h.followUp('If hired, can you provide proof of your right to work?')).toBe('');
    expect(h.followUp('Are you subject to a non-compete? If yes, explain')).toBe('');
  });
});

describe('a numbers-only box', () => {
  it('gets the figure alone', () => {
    expect(h.bareNumber('3.84 LPA (INR 3,84,000 a year)')).toBe('3.84');
    expect(h.bareNumber('15 LPA (INR 15,00,000 a year)')).toBe('15');
    expect(h.bareNumber('INR 1,25,000 a month')).toBe('125000');
    expect(h.bareNumber('USD 40k a year; open to discussion')).toBe('40000');
    expect(h.bareNumber('Market rate')).toBe('');
  });
});

describe('a form that asks for no AI help', () => {
  it('reads the same on the page and on the server, and passes over AI work', () => {
    const asks = [
      'Why do you believe you’re a good fit for this role? (Please avoid AI-generated responses)',
      'Answer in your own words, without AI',
      "Please don't use AI for this application.",
      'Please do not use AI tools',
      'We reject AI-generated answers',
      'Write this without the help of ChatGPT',
    ];
    const fine = [
      'You will review AI-generated code and improve it',
      'Have you shipped AI-generated content features?',
      'We build tools with or without AI. Apply now!',
      'We do not believe AI replaces people',
      'Avoid AI hype: we ship',
      'You can apply from anywhere. Teams without AI skills learn fast',
    ];
    for (const rule of [h.noAiRule, noAiRule]) {
      for (const t of asks) expect(rule(t), t).not.toBe('');
      for (const t of fine) expect(rule(t), t).toBe('');
    }
  });
});

describe('a pay question that shares a word with a consent', () => {
  it('is not a consent, unless it asks you to agree', () => {
    expect(h.notConsent('What are your expectations in terms of compensation?')).toBe(true);
    expect(h.notConsent('Are you bound by a non-compete agreement?')).toBe(true);
    expect(h.notConsent('I agree to the compensation terms')).toBe(false);
    expect(h.notConsent('I accept the terms and privacy policy')).toBe(false);
  });
});

describe('teach defaults (2026-12-19)', () => {
  it('knows an AI-screening consent box from other boxes', () => {
    expect(h.aiConsent('I consent to the use of AI tools to help review my application')).toBe(true);
    expect(h.aiConsent('I agree that my data may be processed by automated means during recruitment')).toBe(true);
    expect(h.aiConsent('I have read the privacy policy')).toBe(false);
    expect(h.aiConsent('I have used AI tools in my work')).toBe(false);
  });
  it('starts on 1 Jan, or two weeks from today when that comes first', () => {
    const iso = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
    expect(iso(h.startDay(new Date(2026, 11, 19)))).toBe('2027-1-1');
    expect(iso(h.startDay(new Date(2027, 0, 5)))).toBe('2027-1-19');
  });
});
