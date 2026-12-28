import { expect, it } from 'vitest';
import { countryFrom, homeOf, locatedIn } from '@/lib/geo/city-companies';
import { cityList, TOP_CITIES } from './constants';

it('offers each country cities that RADAR reads as being in that country', () => {
  for (const [country, cities] of Object.entries(TOP_CITIES)) {
    expect(cityList(countryFrom(country)!.code)).toBe(country);
    for (const city of cities) expect(locatedIn(homeOf(country), city), city).toBe(true);
  }
  expect(cityList('KE')).toBeUndefined();
});
