import { describe, expect, it } from 'vitest';
import { payLpa, belowPayFloor } from '@/lib/vault/filters';
import { parseSalaryRange, salaryIn } from './utils';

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

describe('salaryIn reads only the figure and the words right after it', () => {
  it('a number after the period is no second figure', () =>
    expect(salaryIn('₹50,000 a month · 2 days ago')).toEqual({
      min: 600000,
      max: null,
      currency: 'INR',
      period: 'month',
    }));
  it('a word elsewhere in a JD never sets the period', () =>
    expect(salaryIn('CTC ₹12,00,000 for the role. We run monthly team offsites.')).toMatchObject({
      min: 1200000,
      period: null,
    }));
  it('years of experience are not pay, and a unit stays inside its own range', () => {
    expect(salaryIn('2-4 years experience. CTC 6 LPA')).toEqual({
      min: 600000,
      max: null,
      currency: 'INR',
      period: 'year',
    });
    expect(parseSalaryRange('5 years, $90-120k')).toMatchObject({ min: 5, max: 90000 });
  });
});

describe('guards on known periods', () => {
  it('a tiny yearly figure is unknown pay, never under the floor', () => {
    expect(payLpa(job(2, 4, 'year'))).toBeNull();
    expect(belowPayFloor(job(2, 4, 'year'))).toBe(false);
  });
  it('Lever pay by the day, week or one-time is left out', async () => {
    const { leverPay } = await import('./adapters');
    for (const interval of ['per-week-salary', 'per-day-wage', 'one-time'])
      expect(leverPay({ min: 2000, max: 3000, currency: 'INR', interval })).toEqual({
        salary_min: null,
        salary_max: null,
        salary_currency: null,
        salary_period: null,
      });
  });
});
