import { expect, it } from 'vitest';
import { countryLimit } from './country-limit';

it('reads the country a job is limited to, from the JD or the form', () => {
  const us = 'the United States';
  for (const [text, want] of [
    ['If hired, can you provide proof of your legal right to work and remain in the United States?', us],
    ['Are you legally authorized to work in the United States?', us],
    ['Must have U.S. work authorization.', us],
    ['This role is remote. Candidates must be based in the UK', 'the United Kingdom'],
    ['Open to applicants located in Canada', 'Canada'],
    ['US only. We are unable to sponsor visas.', us],
    ['We work remotely and you can join us from anywhere', null],
    ['Are you authorized to work in the country you live in?', null],
    ['You must be authorized to work in India or the US', null],
    ['Our customers are in the United States and we work hard', null],
    ['Must be eligible to work in the US. We sponsor visas for great people.', null],
  ] as const)
    expect(countryLimit(text), text).toBe(want);
  // A question about needing a visa is no offer of one.
  expect(
    countryLimit('Authorized to work in the US?\nWill you now or in the future require the company to sponsor you?'),
  ).toBe(us);
});

it('reads the limit against the home of the account', () => {
  const us = 'Are you legally authorized to work in the United States?';
  for (const [text, home, want] of [
    [us, 'usa', null],
    [us, 'germany', 'the United States'],
    ['You must be authorized to work in India', 'usa', 'India'],
    ['You must be authorized to work in India', 'india', null],
    ['Candidates must be based in the EU', 'france', null],
    ['Candidates must be based in the EU', 'uk', 'the EU'],
    ['Must be based in Canada', 'kenya', 'Canada'],
    ['You must be authorized to work in the UK or the US', 'uk', null],
  ] as const)
    expect(countryLimit(text, home), `${home}: ${text}`).toBe(want);
});
