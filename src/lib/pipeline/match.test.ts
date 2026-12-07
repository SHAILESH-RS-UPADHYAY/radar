import { describe, expect, it } from 'vitest';
import { pickForVault, titleKey, titleTwins } from './match';

describe('titleTwins', () => {
  it('reads a title without its team, place or level suffix', () => {
    expect(titleKey('Software Engineer - Platform')).toBe('software engineer');
    expect(titleKey('AI Engineer (Remote, India)')).toBe('ai engineer');
    expect(titleKey('Backend Engineer | Bengaluru')).toBe('backend engineer');
    expect(titleKey('C++ / C# Developer')).toBe('c++ c# developer');
  });
  it('gives a job without a vector the median similarity of open jobs with its title', () => {
    const jobs = [
      { id: 'a', title: 'AI Engineer' },
      { id: 'b', title: 'AI Engineer - Agents' },
      { id: 'c', title: 'AI Engineer (Remote)' },
      { id: 'd', title: 'Account Executive' },
    ];
    const twin = titleTwins(
      jobs,
      new Map([
        ['a', 0.7],
        ['b', 0.6],
        ['c', 0.65],
        ['d', 0.4],
      ]),
    );
    expect(twin('AI Engineer | London')).toBe(0.65);
    expect(twin('Account Executive')).toBe(0.4);
    expect(twin('Data Scientist')).toBeUndefined();
  });
});

describe('pickForVault', () => {
  const c = (id: string, company: string, score: number) => ({ id, company, score });
  it('keeps the best per company up to the cap, counting what the company already holds', () => {
    const list = [c('a1', 'amazon', 90), c('a2', 'amazon', 95), c('a3', 'amazon', 85), c('e1', 'elevenlabs', 88)];
    expect(pickForVault(list, new Map(), 2)).toEqual(['a2', 'a1', 'e1']);
    expect(pickForVault(list, new Map([['elevenlabs', 2]]), 2)).toEqual(['a2', 'a1']);
  });
  it('counts applications: one application leaves room for one more role, two leave none', () => {
    const list = [c('e1', 'elevenlabs', 99), c('e2', 'elevenlabs', 97), c('s1', 'sarvam', 80)];
    expect(pickForVault(list, new Map([['elevenlabs', 1]]))).toEqual(['e1', 's1']);
    expect(pickForVault(list, new Map([['elevenlabs', 2]]))).toEqual(['s1']);
  });
});
