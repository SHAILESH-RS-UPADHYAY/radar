import { describe, expect, it } from 'vitest';
import { EMPTY, formOf, money, summary, toBody, withDefaults, type SavedSearch } from './search';

const saved: SavedSearch = {
  id: 's1',
  user_id: 'ua',
  name: 'AI roles',
  terms: ['AI engineer', 'ML engineer'],
  places: ['India', 'remote'],
  min_score: 70,
  last_run_at: null,
};

describe('the Recon form', () => {
  it('starts a new search at 2 years, any remote, no other filter', () => {
    expect(toBody({ ...EMPTY, name: 'AI roles' })).toEqual({
      name: 'AI roles',
      terms: [],
      places: [],
      minScore: 70,
      maxYears: 2,
      remote: 'any',
      visa: false,
      payFloor: null,
      payCurrency: 'INR',
      aiOnly: false,
    });
  });

  it('splits the lists on commas and reads a figure written with commas', () => {
    const b = toBody({ ...EMPTY, terms: ' AI engineer, ,ML ', places: 'Pune,remote', pay: '10,00,000', years: '' });
    expect(b).toMatchObject({ terms: ['AI engineer', 'ML'], places: ['Pune', 'remote'], payFloor: 1_000_000 });
    expect(b.maxYears).toBeNull();
  });

  it('sends a figure it cannot read as it is, so the server refuses it instead of saving no floor', () => {
    expect(toBody({ ...EMPTY, pay: '10 LPA' }).payFloor).toBe('10 LPA');
  });

  it('opens a saved search in the form and gives back the same search', () => {
    const full = withDefaults({
      ...saved,
      max_years: 1,
      remote: 'anywhere',
      visa: true,
      pay_floor: 40_000,
      pay_currency: 'USD',
      ai_only: true,
    } as const);
    expect(toBody(formOf(full))).toEqual({
      name: 'AI roles',
      terms: ['AI engineer', 'ML engineer'],
      places: ['India', 'remote'],
      minScore: 70,
      maxYears: 1,
      remote: 'anywhere',
      visa: true,
      payFloor: 40_000,
      payCurrency: 'USD',
      aiOnly: true,
    });
    expect(formOf(withDefaults({ ...saved, max_years: null })).years).toBe('');
  });
});

describe('a saved search', () => {
  it('counts as 2 years before migration 045, and keeps "any" once you choose it', () => {
    expect(withDefaults(saved).max_years).toBe(2);
    expect(withDefaults({ ...saved, max_years: null }).max_years).toBeNull();
  });

  it('says in words what it looks for', () => {
    expect(summary(withDefaults(saved))).toEqual([
      'AI engineer, ML engineer',
      'India, remote',
      'match 70+',
      'up to 2 years',
    ]);
    expect(
      summary(
        withDefaults({
          ...saved,
          terms: [],
          places: [],
          max_years: 0,
          remote: 'remote',
          visa: true,
          pay_floor: 1_000_000,
          pay_currency: 'INR',
          ai_only: true,
        }),
      ),
    ).toEqual([
      'any job title',
      'any place',
      'match 70+',
      'freshers only',
      'remote only',
      'abroad only with a visa or relocation',
      '₹10,00,000+ a year',
      'AI companies only',
    ]);
  });

  it('writes money the way its currency is read', () => {
    expect(money(1_000_000, 'INR')).toBe('₹10,00,000');
    expect(money(40_000, 'USD')).toBe('$40,000');
  });
});
