import { describe, expect, it } from 'vitest';
import { taughtFor } from './answers';
import { learnKey } from '@/lib/validate';

describe('taughtFor', () => {
  const q =
    'Do you have any relatives currently employed by Entrata? Relatives would include a spouse or civil union partner, parents';
  it('a long question matches when the form adds a note the API does not', () => {
    const learned = { [learnKey(q + ' (Entrata maintains a Nepotism and Dating Policy)')]: 'No' };
    expect(taughtFor(learned, q)).toBe('No');
  });
  it('short questions still need the exact text', () => {
    expect(taughtFor({ [learnKey('City')]: 'Chandigarh' }, 'City')).toBe('Chandigarh');
    expect(taughtFor({ [learnKey('City of birth')]: 'X' }, 'City')).toBeUndefined();
  });
});
