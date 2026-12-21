// The work and study entries a form asks for one at a time (SmartRecruiters' Experience and Education), read from the
// master resume. The extension types them into the page's own entry form, so nothing here is written by a model:
// titles, companies and descriptions are the resume's own words.

import type { TailoredResume } from '@/lib/ai/tailor';

export interface WorkEntry {
  title: string;
  company: string;
  /** The city alone ("Mohali"): the form's place list adds the state and country. */
  city: string;
  /** "2026-06". Empty when the resume gives no month: the form's month picker cannot be answered then. */
  from: string;
  to: string;
  current: boolean;
  description: string;
}
export interface StudyEntry {
  school: string;
  degree: string;
  major: string;
  city: string;
  from: string;
  to: string;
  description: string;
}
export interface History {
  experience: WorkEntry[];
  education: StudyEntry[];
}

const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE =
  /(?:\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*|\b(\d{1,2})\s*\/\s*)?\b((?:19|20)\d{2})\b/gi;

/** Every month in a line of dates, in order: "Jun 2026 - Present" → ["2026-06"]. A bare year gives no month: "". */
export function monthsIn(dates: string): string[] {
  // The kit keeps a month as "2022-08".
  const text = dates.replace(/\b((?:19|20)\d{2})-(\d{2})\b/g, '$2/$1');
  return [...text.matchAll(DATE)].map(([, name, number, year]) => {
    const month = name ? MONTHS.indexOf(name.toLowerCase()) + 1 : Number(number || 0);
    return month >= 1 && month <= 12 ? `${year}-${String(month).padStart(2, '0')}` : '';
  });
}

/** "B.E. in Computer Science Engineering (AI/ML)" → the degree and what it is in. */
export function degreeParts(text: string): { degree: string; major: string } {
  const all = plain(text);
  const m =
    /^(.+?)\s+in\s+(.+)$/i.exec(all) ||
    /^((?:[A-Z]\.){1,3}[A-Za-z]*\.?|[BM]\.?Tech|[BM]\.?Sc|[BM]E|[BM]CA|MBA|Ph\.?D)\.?\s*[,:-]?\s+(.+)$/.exec(all) ||
    /^(.+?)\s*[,:]\s+(.+)$/.exec(all);
  return m ? { degree: m[1].trim(), major: m[2].trim() } : { degree: all, major: '' };
}

/** The first one or two lines the resume says about a job, as they stand. */
const describe = (bullets: string[]) => {
  const [first = '', second = ''] = bullets.map(plain).filter(Boolean);
  return second && (first + ' ' + second).length <= 320 ? `${first} ${second}` : first;
};
const cityOf = (place: string) => {
  const city = plain(place).split(',')[0].trim();
  return /remote|hybrid|on-?site|^$/i.test(city) ? '' : city;
};

/**
 * `study` is the Application Kit's own start and end of education ("Aug 2022", "May 2026"): a resume gives years only
 * for a degree, and the form wants months.
 */
export function historyOf(master: TailoredResume | null, study: { start?: string; end?: string } = {}): History | null {
  if (!master) return null;
  const experience = master.experience.map((e) => {
    const [from = '', to = ''] = monthsIn(e.dates);
    const current = /present|current|now|ongoing|till date/i.test(e.dates);
    return {
      title: plain(e.title),
      company: plain(e.company),
      city: cityOf(e.location),
      from,
      to: current ? '' : to,
      current,
      description: describe(e.bullets),
    };
  });
  const education = master.education.map((e) => {
    const [from = '', to = ''] = monthsIn(e.dates);
    const [school, ...place] = plain(e.school).split(',');
    return {
      school: school.trim(),
      ...degreeParts(e.degree),
      city: cityOf(place.join(',')),
      from: monthsIn(study.start || '')[0] || from,
      to: monthsIn(study.end || '')[0] || to,
      description: plain(e.details),
    };
  });
  return experience.length || education.length ? { experience, education } : null;
}
