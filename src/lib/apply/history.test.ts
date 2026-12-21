import { describe, expect, it } from 'vitest';
import type { TailoredResume } from '@/lib/ai/tailor';
import { degreeParts, historyOf, monthsIn } from './history';

const master = {
  experience: [
    {
      title: 'AI Engineer',
      company: 'WebVory',
      location: 'Mohali, India',
      dates: 'Jun 2026 – Present',
      bullets: ['Built **AgentHub** with React and FastAPI.', 'Cut p95 latency from 1.2s to 660ms.'],
    },
    { title: 'NLP Engineer', company: 'IOTA', location: 'Remote', dates: 'Feb 2024 - Apr 2024', bullets: [] },
  ],
  education: [
    {
      degree: 'B.E. Computer Science Engineering (AI/ML)',
      school: 'Chandigarh University, Mohali',
      dates: '2022 – 2026',
      details: '',
    },
  ],
} as unknown as TailoredResume;

describe('historyOf', () => {
  it('reads months, the current job and the city from the resume as written', () => {
    const { experience } = historyOf(master)!;
    expect(experience[0]).toEqual({
      title: 'AI Engineer',
      company: 'WebVory',
      city: 'Mohali',
      from: '2026-06',
      to: '',
      current: true,
      description: 'Built AgentHub with React and FastAPI. Cut p95 latency from 1.2s to 660ms.',
    });
    expect(experience[1]).toMatchObject({ city: '', from: '2024-02', to: '2024-04', current: false, description: '' });
  });

  it('splits the degree, and takes the months of study from the kit when the resume has years only', () => {
    expect(historyOf(master)!.education[0]).toMatchObject({ from: '', to: '' });
    expect(historyOf(master, { start: 'Aug 2022', end: 'May 2026' })!.education[0]).toEqual({
      school: 'Chandigarh University',
      degree: 'B.E.',
      major: 'Computer Science Engineering (AI/ML)',
      city: 'Mohali',
      from: '2022-08',
      to: '2026-05',
      description: '',
    });
  });

  it('gives nothing without a master resume', () => {
    expect(historyOf(null)).toBeNull();
  });
});

it('monthsIn reads names and numbers, and leaves a bare year without a month', () => {
  expect(monthsIn('January 2026 to 05/2026')).toEqual(['2026-01', '2026-05']);
  expect(monthsIn('2022 - 2026')).toEqual(['', '']);
  expect(monthsIn('2022-08')).toEqual(['2022-08']);
});

it('degreeParts keeps a degree it cannot split', () => {
  expect(degreeParts('Bachelor of Engineering in Computer Science')).toEqual({
    degree: 'Bachelor of Engineering',
    major: 'Computer Science',
  });
  expect(degreeParts('B.Tech, Electronics')).toEqual({ degree: 'B.Tech', major: 'Electronics' });
  expect(degreeParts('Diploma')).toEqual({ degree: 'Diploma', major: '' });
});
