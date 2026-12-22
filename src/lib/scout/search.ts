// A saved Recon search: its filters (migration 045) with their defaults, how the form reads and writes it, and how it
// reads in words. No server code here: the page, the API and the worker share it.

export const REMOTE = { any: 'Any', remote: 'Remote only', anywhere: 'Remote from anywhere' } as const;
export type Remote = keyof typeof REMOTE;
// The ECB publishes a rate for each of these (src/lib/apply/fx.ts), so any two can be compared.
export const PAY_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'CHF', 'JPY'] as const;

export interface Filters {
  /** The most years a job may ask for; null: any. */
  max_years: number | null;
  remote: Remote;
  /** Jobs abroad have to offer a visa or relocation. */
  visa: boolean;
  /** Pay for a year, in pay_currency. */
  pay_floor: number | null;
  pay_currency: string | null;
  ai_only: boolean;
}
export const DEFAULTS: Filters = {
  max_years: 2,
  remote: 'any',
  visa: false,
  pay_floor: null,
  pay_currency: null,
  ai_only: false,
};

/** A row of saved_searches. A database without migration 045 has none of the filters. */
export interface SavedSearch extends Partial<Filters> {
  id: string;
  user_id: string;
  name: string;
  terms: string[];
  places: string[];
  min_score: number;
  last_run_at: string | null;
}
export type FullSearch = SavedSearch & Filters;
export const withDefaults = (s: SavedSearch): FullSearch => ({ ...DEFAULTS, ...s });

/** Why a search leaves a job out, in the order the filters are tried, and how the inbox and the worker's log say it. */
export const DROPS = {
  score: 'match score',
  title: 'other job titles',
  place: 'other places',
  senior: 'senior titles',
  notRemote: 'not remote',
  remoteLimited: 'remote in one country only',
  notAi: 'not an AI company',
  pay: 'pay too low',
  years: 'asks more years',
  visa: 'abroad without visa or relocation',
} as const;
export type Drop = keyof typeof DROPS;

/** "asks more years 12, senior titles 3". Pure. */
export const dropWords = (dropped: Partial<Record<Drop, number>>) =>
  (Object.keys(DROPS) as Drop[])
    .filter((k) => dropped[k])
    .map((k) => `${DROPS[k]} ${dropped[k]}`)
    .join(', ');

/** ₹10,00,000 or $40,000. Pure. */
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);

/** What a search looks for, in words. Pure. */
export function summary(s: FullSearch): string[] {
  const years =
    s.max_years === null
      ? 'any experience'
      : s.max_years === 0
        ? 'freshers only'
        : `up to ${s.max_years} year${s.max_years === 1 ? '' : 's'}`;
  return [
    s.terms.join(', ') || 'any job title',
    s.places.join(', ') || 'any place',
    `match ${s.min_score}+`,
    years,
    s.remote === 'any' ? '' : REMOTE[s.remote].toLowerCase(),
    s.visa ? 'abroad only with a visa or relocation' : '',
    s.pay_floor && s.pay_currency ? `${money(s.pay_floor, s.pay_currency)}+ a year` : '',
    s.ai_only ? 'AI companies only' : '',
  ].filter(Boolean);
}

/** The form's boxes as typed. `years` is '' for any. */
export interface Form {
  name: string;
  terms: string;
  places: string;
  min: string;
  years: string;
  remote: Remote;
  visa: boolean;
  pay: string;
  currency: string;
  ai: boolean;
}
export const EMPTY: Form = {
  name: '',
  terms: '',
  places: '',
  min: '70',
  years: String(DEFAULTS.max_years),
  remote: 'any',
  visa: false,
  pay: '',
  currency: 'INR',
  ai: false,
};

export const formOf = (s: FullSearch): Form => ({
  name: s.name,
  terms: s.terms.join(', '),
  places: s.places.join(', '),
  min: String(s.min_score),
  years: s.max_years === null ? '' : String(s.max_years),
  remote: s.remote,
  visa: s.visa,
  pay: s.pay_floor ? String(s.pay_floor) : '',
  currency: s.pay_currency || EMPTY.currency,
  ai: s.ai_only,
});

const split = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
/** "10,00,000" → 1000000. What is no number goes as typed: JSON would turn NaN into null, which saves no floor. */
const figure = (s: string) => {
  const digits = s.replace(/[\s,]/g, '');
  return !digits ? null : Number.isFinite(Number(digits)) ? Number(digits) : s;
};
/** What the form sends to /api/scout/searches. Pure. */
export const toBody = (f: Form) => ({
  name: f.name,
  terms: split(f.terms),
  places: split(f.places),
  minScore: Number(f.min),
  maxYears: f.years === '' ? null : Number(f.years),
  remote: f.remote,
  visa: f.visa,
  payFloor: figure(f.pay),
  payCurrency: f.currency,
  aiOnly: f.ai,
});
