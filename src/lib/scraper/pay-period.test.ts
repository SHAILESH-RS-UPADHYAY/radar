import { describe, expect, it } from 'vitest';
import { payLpa, belowPayFloor } from '@/lib/vault/filters';
import { parseSalaryRange } from './utils';

describe('parseSalaryRange converts to a year once, and says what period it read', () => {
  it.each([
    ['₹30,000 - ₹60,000 a month', { min: 360000, max: 720000, currency: 'INR', period: 'month' }],
    ['₹45,000 per month', { min: 540000, max: null, currency: 'INR', period: 'month' }],
    ['$120K – $150K a year', { min: 120000, max: 150000, currency: 'USD', period: 'year' }],
    ['$30-$80/hr', { min: 30, max: 80, currency: 'USD', period: 'hour' }],
    ['$45 per hour', { min: 45, max: null, currency: 'USD', period: 'hour' }],
    ['12-18 LPA', { min: 1200000, max: 1800000, currency: 'INR', period: 'year' }],
    ['₹12L-18L', { min: 12, max: 18, currency: 'INR', period: null }],
    ['$120K – $150K', { min: 120000, max: 150000, currency: 'USD', period: null }],
    ['₹50,000', { min: 50000, max: null, currency: 'INR', period: null }],
  ])('%s', (text, want) => expect(parseSalaryRange(text)).toEqual(want));
});

const job = (salary_min: number | null, salary_max: number | null, salary_period?: string | null) =>
  ({ job: { salary_min, salary_max, salary_currency: 'INR', salary_period } }) as Parameters<typeof payLpa>[0];

describe('payLpa reads a known period as stored', () => {
  it('a monthly alert stored as a year is never multiplied again (₹15k a month is 1.8 LPA, not 21.6)', () => {
    expect(payLpa(job(180000, null, 'month'))).toBe(1.8);
    expect(belowPayFloor(job(180000, null, 'month'))).toBe(true);
  });
  it('a yearly figure stays yearly', () => expect(payLpa(job(1200000, 1800000, 'year'))).toBe(18));
  it('hourly pay is no year’s pay', () => {
    expect(payLpa(job(500, 800, 'hour'))).toBeNull();
    expect(belowPayFloor(job(500, 800, 'hour'))).toBe(false);
  });
  it('an old row with no period keeps the small-figure guess', () => expect(payLpa(job(30000, 60000, null))).toBe(7.2));
});

describe('Lever states the interval', () => {
  it('stores a month’s pay ×12 with its period, an hour’s as it is', async () => {
    const { leverPay } = await import('./adapters');
    expect(leverPay({ min: 50000, max: 80000, currency: 'INR', interval: 'per-month-salary' })).toEqual({
      salary_min: 600000,
      salary_max: 960000,
      salary_currency: 'INR',
      salary_period: 'month',
    });
    expect(leverPay({ min: 40, max: 60, currency: 'USD', interval: 'per-hour-wage' }).salary_period).toBe('hour');
    expect(leverPay({ min: 90000, currency: 'USD', interval: 'per-year-salary' }).salary_min).toBe(90000);
    expect(leverPay(undefined).salary_period).toBeNull();
  });
});
