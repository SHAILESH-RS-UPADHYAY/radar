import { describe, expect, it } from 'vitest';
import { sharedLink } from './shared-link';

describe('a shared job link', () => {
  it('takes the first link from what an app shared, without its query', () => {
    expect(
      sharedLink(null, 'Look at this role https://jobs.lever.co/acme/123-abc?lever-source=LinkedIn.', 'AI Eng'),
    ).toBe('https://jobs.lever.co/acme/123-abc');
    expect(sharedLink('https://boards.greenhouse.io/acme/jobs/42/', null)).toBe(
      'https://boards.greenhouse.io/acme/jobs/42',
    );
    expect(sharedLink(undefined, 'no link here', 'title')).toBeNull();
  });
});
