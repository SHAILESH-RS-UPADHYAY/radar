import { describe, expect, it } from 'vitest';
import { cleanSent, MAX_SENT } from './sent';

describe('cleanSent', () => {
  it('keeps question and answer pairs, trimmed', () => {
    expect(cleanSent([{ q: ' Why us? ', a: ' I built RADAR. ' }])).toEqual([{ q: 'Why us?', a: 'I built RADAR.' }]);
  });

  it('drops secrets, blanks and anything that is not a pair', () => {
    const junk = [
      { q: 'Password', a: 'x' },
      { q: 'Passport number', a: 'y' },
      { q: 'Name', a: ' ' },
      null,
      'x',
      { q: 3 },
    ];
    expect(cleanSent(junk)).toEqual([]);
  });

  it('caps the list and every answer', () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ q: 'Q' + i, a: 'a'.repeat(5000) }));
    const out = cleanSent(many);
    expect(out).toHaveLength(MAX_SENT);
    expect(out[0].a).toHaveLength(4000);
  });

  it('takes nothing but an array', () => {
    expect(cleanSent({ q: 'Why us?', a: 'Because' })).toEqual([]);
  });
});
