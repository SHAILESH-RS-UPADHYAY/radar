// What a person's own country changes on a form: the countries a question names, whether their papers are enough there,
// their money and the city they live in. The owner's own rules (India, lakhs, the floors) are in answers.ts.

import {
  countryList,
  homeOf,
  isAnywhere,
  isCountry,
  isKnownCity,
  locatedIn,
  openTo,
  placeFit,
  regionOf,
  sharedPapers,
} from '@/lib/geo/city-companies';
import { currencyIn, EURO_PLACE } from './fx';

/** A home's full name: "usa" is United States. '' for none. */
export const countryName = (home: string): string =>
  (home && countryList().find((c) => homeOf(c.name) === home)?.name) || '';

/**
 * The countries a question names, in order, as homes ("usa"); "europe" for the EU. "us" is one in capitals only, and
 * in a question written all in capitals only after THE. New Mexico and New Jersey are not Mexico and Jersey. Pure.
 */
export function countriesAsked(label: string): string[] {
  const words = label.replace(/\b([A-Z])\.(?=[A-Z]\b)/g, '$1').match(/[\p{L}&’']+/gu) || [];
  const capitals = label === label.toUpperCase();
  const country = (from: number, n: number) => {
    const name = words.slice(from, from + n).join(' ');
    const before = words[from - 1] || '';
    if (n === 1 && /^new$/i.test(before)) return '';
    if (name.length < 4 && (name !== name.toUpperCase() || (capitals && !/^the$/i.test(before)))) return '';
    const region = regionOf(name) ?? (/^euro(pean union|zone)$/i.test(name) ? 'europe' : null);
    if (region) return region === 'europe' || region === homeOf(name) ? region : '';
    return isCountry(name) ? name.toLowerCase() : '';
  };
  const out = new Set<string>();
  for (let i = 0; i < words.length; i++)
    for (let n = Math.min(5, words.length - i); n > 0; n--) {
      const found = country(i, n);
      if (!found) continue;
      out.add(found);
      i += n - 1;
      break;
    }
  return [...out];
}

/**
 * Whether the papers of your country may be enough to work: in a country the question names, else where the job is.
 * false = abroad, a visa is needed; null = no place is named, or a region your country is only a part of.
 */
export function papersFor(home: string, label: string, location: string | null | undefined): boolean | null {
  if (!home) return null;
  const asked = countriesAsked(label);
  const each = (asked.length ? asked : [location]).map((place) => {
    const here = locatedIn(home, place);
    if (here !== false) return here;
    return sharedPapers(home, place) || (openTo(home, place) ? null : false);
  });
  return each.includes(true) ? true : each.includes(null) ? null : false;
}

// The money of the countries fx.ts does not name.
const MONEY: Record<string, string> = Object.fromEntries(
  'india INR,usa USD,uk GBP,new zealand NZD,germany EUR,uae AED,japan JPY,china CNY,south korea KRW,taiwan TWD,hong kong sar china HKD,sweden SEK,norway NOK,denmark DKK,iceland ISK,czechia CZK,hungary HUF,romania RON,türkiye TRY,ukraine UAH,israel ILS,saudi arabia SAR,qatar QAR,kuwait KWD,bahrain BHD,oman OMR,egypt EGP,south africa ZAR,nigeria NGN,kenya KES,ghana GHS,pakistan PKR,bangladesh BDT,sri lanka LKR,nepal NPR,philippines PHP,indonesia IDR,malaysia MYR,thailand THB,vietnam VND,argentina ARS,chile CLP,colombia COP,peru PEN'
    .split(',')
    .map((pair) => [pair.slice(0, -4), pair.slice(-3)]),
);
const DOLLARS = /^(USD|CAD|AUD|NZD|SGD|HKD|TWD)$/;
const CODES = new Set(Object.values(MONEY));

/** The currency a place pays in ("London", "Dubai, UAE", "kenya"), '' when RADAR does not know it. Pure. */
export function moneyAt(place: string | null | undefined): string {
  if (!place) return '';
  const home = Object.keys(MONEY).find((k) => locatedIn(k, place) === true);
  return home ? MONEY[home] : currencyIn(place) || (EURO_PLACE.test(place) ? 'EUR' : '');
}

/**
 * The currency a figure or a question names: "£60,000", "AED 240,000", "6 LPA". "$" is the dollar of `there`, and
 * rupees or lakhs are those of `there` beside India. '' for none. Pure.
 */
export function moneyIn(text: string, there = ''): string {
  if (/₹|\b(inr|lpa)\b/i.test(text)) return 'INR';
  if (/\b(rs|rupees?|lakhs?|lacs?)\b/i.test(text)) return /^(PKR|LKR|NPR|BDT)$/.test(there) ? there : 'INR';
  // A long question in capitals ("PLEASE TRY TO…") names no Turkish lira.
  const codes = text.length < 25 || text !== text.toUpperCase() ? text.match(/\b[A-Z]{3}\b/g) || [] : [];
  const code = codes.find((c) => CODES.has(c));
  return code || currencyIn(text) || (text.includes('$') ? (DOLLARS.test(there) ? there : 'USD') : '');
}

export interface HomePlaces {
  /** Answers taught on earlier forms, by question (learnKey). */
  learned?: Record<string, string>;
  /** Where they want to work. */
  places: string[];
  /** The contact lines of the saved resume. */
  contact: string[];
  resumeText: string;
}
const CITY_Q =
  /^(current )?city( of residence)?$|^location city$|^(what|which) (city|town) (do|are) you\b(?!.*\b(want|like|prefer))|^where (do|are) you (currently )?(live|living|based|located|resid)/;
const isCity = (p: string) =>
  p.trim().length > 1 &&
  p.length <= 60 &&
  !isAnywhere(p) &&
  !/^(yes|no|none|n\/?a)\b|\b(remote|hybrid)\b/i.test(p) &&
  (isKnownCity(p) || (!isCountry(p) && !regionOf(p)));

/**
 * The city someone lives in: the one they typed on a form, else one of their places that their resume opens with. A
 * place they only want to work in ("Worldwide", "Dubai") is never where they live, so it is '' and asked once. Pure.
 */
export function cityOf({ learned = {}, places, contact, resumeText }: HomePlaces): string {
  const said = Object.entries(learned).find(([q, a]) => CITY_Q.test(q) && isCity(a))?.[1];
  if (said) return said.trim();
  const top = [...contact, resumeText.slice(0, 500)].join('\n');
  return places.find((p) => isCity(p) && placeFit([p], top).kind === 'city') || '';
}
