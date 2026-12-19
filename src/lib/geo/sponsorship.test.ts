import { describe, expect, it } from 'vitest';
import { abroadOffer } from './sponsorship';

describe('abroadOffer', () => {
  it.each([
    ['Visa sponsorship available for the right candidate.', 'visa'],
    ['Visa sponsorship is provided.', 'visa'],
    ['We sponsor visas for engineers moving to Berlin.', 'visa'],
    ['Sponsorship offered.', 'visa'],
    ['We are open to candidates who need sponsorship.', 'visa'],
    ['We offer visa sponsorship and a relocation package.', 'visa'],
    ['Relocation support to Amsterdam.', 'relocation'],
    ['Generous relocation assistance.', 'relocation'],
    ['A relocation package is included.', 'relocation'],
    ['Relocation provided.', 'relocation'],
    ['We will relocate you to Dublin.', 'relocation'],
  ])('%s → %s', (text, want) => expect(abroadOffer(text)).toBe(want));

  it.each([
    'No sponsorship.',
    'We are unable to sponsor visas.',
    'We cannot sponsor work visas at this time.',
    'Visa sponsorship is not available for this role.',
    'Sponsorship not available.',
    'You must be authorized to work in the US without sponsorship.',
    'No relocation.',
    'Relocation is not offered.',
    'Will you now or in the future require sponsorship?',
    'Visa sponsorship available: No',
    'Relocation provided: No',
    'Relocation package: N/A',
    'Is visa sponsorship available?',
    'A great team in Berlin.',
    '',
  ])('says nothing for %j', (text) => expect(abroadOffer(text)).toBeNull());

  it('reads each sentence apart: a no in one does not cancel a yes in another', () => {
    expect(abroadOffer('No relocation for interns.\nVisa sponsorship available for full-time hires.')).toBe('visa');
  });
});
