import { describe, expect, it } from 'vitest';
import {
  canonicalCity,
  cityAliases,
  inStrictCity,
  isAnywhere,
  isCountry,
  isKnownCity,
  knownCompaniesIn,
  locatedInIndia,
  placeFit,
  tidyPlaces,
} from './city-companies';

describe('city aliases', () => {
  it('maps alternate spellings to one city', () => {
    expect(canonicalCity('bengaluru')).toBe('Bangalore');
    expect(canonicalCity('Gurgaon')).toBe('Gurugram');
    expect(cityAliases('Bangalore')).toContain('bengaluru');
    expect(cityAliases('Atlantis')).toEqual(['atlantis']);
  });
  it('puts a longer name of a city under that city', () => {
    expect(canonicalCity('New York City')).toBe('New York');
    expect(canonicalCity('San Francisco Bay Area')).toBe('San Francisco');
    expect(canonicalCity('Bangalore City')).toBe('Bangalore');
    expect(canonicalCity('Atlantis')).toBe('Atlantis');
  });
});

describe('isCountry', () => {
  it('knows countries by name and RADAR regions, and keeps city-states as cities', () => {
    expect(isCountry('Poland')).toBe(true);
    expect(isCountry('United States')).toBe(true);
    expect(isCountry('US')).toBe(true);
    expect(isCountry('Singapore')).toBe(false);
    expect(isCountry('Paris')).toBe(false);
    expect(isCountry('Hong Kong')).toBe(false);
  });
});

describe('knownCompaniesIn', () => {
  it('lists only companies established in that city', () => {
    const chandigarh = knownCompaniesIn(['Chandigarh']).map((c) => c.name);
    expect(chandigarh).toEqual(['Infosys']);
    expect(chandigarh).not.toContain('Amazon');
  });
  it('merges several cities without duplicates', () => {
    const names = knownCompaniesIn(['Bangalore', 'Hyderabad']).map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['Flipkart', 'Darwinbox']));
  });
  it('returns nothing for unknown cities', () => {
    expect(knownCompaniesIn(['Atlantis'])).toEqual([]);
  });
});

describe('placeFit: whole words, every segment', () => {
  it('finds the city in any segment of a multi-location posting', () => {
    expect(placeFit(['Pune'], 'Bengaluru / Remote / Pune', null)).toEqual({ kind: 'city', city: 'Pune' });
    expect(placeFit(['Bangalore'], 'Bengaluru, Karnataka, India', null)).toEqual({ kind: 'city', city: 'Bangalore' });
    expect(placeFit(['banglore'], 'Bangalore', null)).toEqual({ kind: 'city', city: 'banglore' });
    expect(placeFit(['Gurugram'], 'Gurgaon, Haryana', null)).toEqual({ kind: 'city', city: 'Gurugram' });
    expect(placeFit(['Mumbai'], 'Navi Mumbai', null)).toEqual({ kind: 'city', city: 'Mumbai' });
  });

  it('never matches an alias inside another word', () => {
    expect(placeFit(['San Francisco'], 'Data transfer team, Berlin', null).kind).toBe('elsewhere');
    expect(placeFit(['Delhi'], 'Pancreas ncrna lab, Boston', null).kind).toBe('elsewhere');
    expect(placeFit(['Pune'], 'Punekar Street, London', null).kind).toBe('elsewhere');
    expect(placeFit(['San Francisco'], 'San Francisco, SF', null).kind).toBe('city');
  });

  it('reads NCR as Delhi, but never the NCR of the Philippines', () => {
    expect(placeFit(['Delhi'], 'Gurugram, NCR', null).kind).toBe('city');
    expect(locatedInIndia('Noida, NCR')).toBe(true);
    for (const manila of ['Taguig, NCR, Philippines', 'Makati, NCR, PH', 'NCR, Metro Manila', 'Parañaque (NCR)']) {
      expect(placeFit(['Delhi', 'Bangalore'], manila, null).kind).toBe('elsewhere');
      expect(locatedInIndia(manila)).toBe(false);
    }
  });

  it('reads remote as a whole word too', () => {
    expect(placeFit(['Pune'], 'Remote, India', null)).toEqual({ kind: 'remote', wanted: false });
    expect(placeFit(['Pune', 'Remote'], 'Remote', null)).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['Pune'], 'Remoteville', null).kind).toBe('elsewhere');
    // A location of just "Anywhere", with no work type, is remote as well.
    expect(placeFit(['Pune', 'Remote'], 'Anywhere', null)).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['Pune'], 'Anywhereville', null).kind).toBe('elsewhere');
  });

  it('counts a remote role open only abroad as elsewhere when you live in India', () => {
    const home = ['Pune', 'bengaluru', 'mohali'];
    for (const loc of ['Remote (United States)', 'Remote (Germany, Portugal)', 'Remote - EMEA', 'US Remote'])
      expect(placeFit(home, loc, 'remote').kind).toBe('elsewhere');
    expect(placeFit(home, 'France', 'remote').kind).toBe('elsewhere');
    // Open to India, or to nowhere in particular: still remote.
    for (const loc of [
      'Remote',
      'Remote (APAC)',
      'Remote, India',
      'Remote (Worldwide)',
      'Anywhere',
      null,
      'Remote (Europe, LATAM, APAC, the US)',
    ])
      expect(placeFit(home, loc, 'remote').kind).toBe('remote');
    // Someone abroad, or with no home city, keeps every remote role.
    expect(placeFit(['London'], 'Remote (United States)', 'remote').kind).toBe('remote');
    expect(placeFit(['Remote'], 'Remote (United States)', 'remote').kind).toBe('remote');
  });
});

describe('placeFit: Worldwide and regions (onboarding)', () => {
  it('reads Worldwide as anywhere: no job is outside it', () => {
    for (const [loc, type] of [
      ['Berlin, Germany', null],
      ['Hawthorne, CA', 'in-office'],
      ['Remote (United States)', 'remote'],
      ['Bengaluru, Karnataka', null],
      [null, null],
    ] as const)
      expect(placeFit(['Worldwide'], loc, type)).toEqual({ kind: 'any' });
    expect(isAnywhere(' worldwide ')).toBe(true);
    expect(isAnywhere('Pune')).toBe(false);
  });

  it('still names your own city when Worldwide sits beside cities', () => {
    const mine = ['Worldwide', 'Pune', 'Remote'];
    expect(placeFit(mine, 'Pune, Maharashtra', null)).toEqual({ kind: 'city', city: 'Pune' });
    expect(placeFit(mine, 'London', null)).toEqual({ kind: 'any' });
    expect(placeFit(mine, 'Remote', 'remote')).toEqual({ kind: 'any' });
  });

  it('finds a job inside a country or region by what its location says', () => {
    const inside: [string, string][] = [
      ['India', 'Bengaluru, Karnataka'],
      ['India', 'Mohali, Punjab'],
      ['USA', 'Hawthorne, CA'],
      ['USA', 'Redmond, WA'],
      ['USA', 'US-CA-Menlo Park'],
      ['USA', 'New York City'],
      ['USA', 'Remote (United States)'],
      ['UK', 'London, , United Kingdom'],
      ['Canada', 'Toronto, Ontario, Canada'],
      ['Australia', 'Melbourne'],
      ['New Zealand', 'New Zealand (Remote)'],
      ['Germany', 'Munich'],
      ['Singapore', 'Singapore'],
      ['UAE', 'Dubai'],
      ['Europe', 'Paris, France'],
      ['Europe', 'London, UK'],
      ['Europe', 'Remote - EMEA'],
      ['Asia & Pacific', 'Tokyo, Japan'],
      ['Asia & Pacific', 'Pune, India'],
      ['Latin America', 'Remote (Brazil)'],
      ['united states', 'Austin, TX'],
    ];
    for (const [region, loc] of inside)
      expect(placeFit([region], loc, null), `${region} ← ${loc}`).toEqual({ kind: 'city', city: region });
  });

  it('keeps a job in another country out', () => {
    expect(placeFit(['India'], 'San Francisco', null).kind).toBe('elsewhere');
    expect(placeFit(['India'], 'Indianapolis, Indiana', null).kind).toBe('elsewhere');
    expect(placeFit(['USA'], 'London', null).kind).toBe('elsewhere');
    expect(placeFit(['Germany'], 'Paris, France', null).kind).toBe('elsewhere');
    expect(placeFit(['UK', 'Canada'], 'Latin America', null).kind).toBe('elsewhere');
  });

  it('treats remote roles as wanted when you picked regions, unless they are tied to a place that is not yours', () => {
    expect(placeFit(['India'], 'Remote', 'remote')).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['USA', 'UK'], null, 'remote')).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['India'], 'Remote (United States)', 'remote').kind).toBe('elsewhere');
    expect(placeFit(['USA', 'UK'], 'Remote (Germany)', 'remote').kind).toBe('elsewhere');
    expect(placeFit(['USA', 'Pune'], 'Remote (India)', 'remote')).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['USA'], 'Remote (Worldwide)', 'remote')).toEqual({ kind: 'remote', wanted: true });
    // A role open to a whole region is open to each country in it; one tied to another region is not.
    expect(placeFit(['UK'], 'Remote (Europe)', 'remote')).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['India'], 'Remote (APAC)', 'remote')).toEqual({ kind: 'remote', wanted: true });
    expect(placeFit(['USA'], 'Remote - EMEA', 'remote').kind).toBe('elsewhere');
  });
});

describe('inStrictCity (autopilot)', () => {
  const off = { remote: false, countryOnly: false };
  it('takes only your cities by default', () => {
    expect(inStrictCity(['Pune'], 'Pune, Maharashtra', null, off)).toBe(true);
    expect(inStrictCity(['Pune'], 'Mumbai', null, off)).toBe(false);
    expect(inStrictCity(['Pune'], 'Remote', 'remote', off)).toBe(false);
    expect(inStrictCity(['Pune'], 'India', null, off)).toBe(false);
  });
  it('takes a job anywhere once you chose Worldwide', () => {
    expect(inStrictCity(['Worldwide'], 'Berlin', null, off)).toBe(true);
    expect(inStrictCity(['Worldwide', 'Pune'], 'Remote', 'remote', off)).toBe(true);
    expect(inStrictCity([], 'Berlin', null, off)).toBe(false);
  });
  it('adds remote roles and country-only postings only when you allow them', () => {
    expect(inStrictCity(['Pune'], 'Remote', 'remote', { remote: true, countryOnly: false })).toBe(true);
    expect(inStrictCity(['Pune'], 'India', null, { remote: false, countryOnly: true })).toBe(true);
    expect(inStrictCity(['Pune'], 'Bengaluru, India', null, { remote: false, countryOnly: true })).toBe(false);
  });
});

describe('locatedInIndia', () => {
  it('reads Indian cities, states and the country, places abroad, and says nothing for remote or unstated', () => {
    for (const loc of [
      'Bengaluru',
      'Gurgaon, Haryana',
      'Remote, India',
      'Indore',
      'Hybrid - Mohali',
      'Pune, MH, IN',
      'Guwahati',
      'Faridabad',
      'Kozhikode',
      'Raipur',
    ])
      expect(locatedInIndia(loc)).toBe(true);
    for (const loc of [
      'London',
      'Toronto, ON (Hybrid)',
      'Remote - US',
      'Berlin, Germany',
      'EMEA',
      'Singapore',
      'Remote (United States)',
      'Malaysia',
    ])
      expect(locatedInIndia(loc)).toBe(false);
    for (const loc of [
      'Remote',
      'Anywhere',
      '',
      null,
      'Multiple locations',
      // Placeholders boards put in the location box (124 and 88 of the owner's matches read as abroad, 2026-12-20).
      'Not specified',
      'Location not specified',
      'Remote job',
      'TBD',
      'N/A',
      'APAC',
      'Remote (APAC)',
      'Remote - Global',
    ])
      expect(locatedInIndia(loc)).toBeNull();
  });

  it('knows cities by any alias', () => {
    expect(isKnownCity('Gurgaon')).toBe(true);
    expect(isKnownCity('bengaluru')).toBe(true);
    expect(isKnownCity('Paris')).toBe(false);
  });
});

describe('Anywhere, typos included', () => {
  it('reads Worldwide, its typos and Anywhere as no limit', async () => {
    const { isAnywhere, placeFit } = await import('./city-companies');
    for (const p of ['Worldwide', 'Worldwie', 'world wide', 'Anywhere', 'Global']) expect(isAnywhere(p), p).toBe(true);
    for (const p of ['Pune', 'Remote', 'World Bank Office']) expect(isAnywhere(p), p).toBe(false);
    expect(tidyPlaces(['Pune', 'Worldwie', ' world wide ', 'pune', 'Anywhere', ''])).toEqual([
      'Pune',
      'Worldwide',
      'Anywhere',
    ]);
    const owner = 'Hyderabad, Pune, Remote, Anywhere, Worldwie'.split(', ');
    expect(placeFit(owner, 'Berlin, Germany').kind).toBe('any');
    expect(placeFit(owner, 'Pune, India').kind).toBe('city');
  });
});

describe('the home country of an account', () => {
  it('reads the country from onboarding, and takes India when it names none it knows', async () => {
    const { homeOf, locatedIn, openTo } = await import('./city-companies');
    expect(homeOf('United States')).toBe('usa');
    expect(homeOf('UK')).toBe('uk');
    expect(homeOf('Germany')).toBe('germany');
    for (const unknown of ['Other', '', null, 'Europe', 'Narnia']) expect(homeOf(unknown)).toBe('india');
    expect(locatedIn('germany', 'Berlin, Germany')).toBe(true);
    expect(locatedIn('germany', 'Pune, India')).toBe(false);
    expect(locatedIn('germany', 'Austin, TX')).toBe(false);
    expect(locatedIn('germany', 'Remote')).toBeNull();
    expect(locatedIn('india', 'Pune')).toBe(true);
    expect(openTo('uk', 'Remote (EMEA)')).toBe(true);
    expect(openTo('uk', 'Remote (APAC)')).toBe(false);
    expect(openTo('singapore', 'Remote (APAC)')).toBe(true);
    expect(openTo('usa', 'Worldwide')).toBe(true);
  });
  it('takes any country there is as a home', async () => {
    const { countryList, homeOf, locatedIn, openTo, otherRegion, sharedPapers } = await import('./city-companies');
    expect(homeOf('France')).toBe('france');
    expect(homeOf('Kenya')).toBe('kenya');
    expect(homeOf('United States of America')).toBe('usa');
    expect(homeOf('European Union')).toBe('india');
    for (const [home, location, want] of [
      ['france', 'Paris, France', true],
      ['france', 'Paris', null], // its cities are not listed here, so this is not known to be abroad
      ['france', 'Madrid, Spain', false],
      ['france', 'Berlin', false],
      ['france', 'Austin, TX', false],
      ['france', 'Pune', false],
      ['france', 'Tokyo', false],
      ['france', 'Remote', null],
      ['kenya', 'Nairobi', null],
      ['kenya', 'Nairobi, Kenya', true],
      ['kenya', 'Lisbon', false],
      ['türkiye', 'Istanbul, Turkey', true],
      ['czechia', 'Brno, Czech Republic', true],
    ] as const)
      expect(locatedIn(home, location), `${home}: ${location}`).toBe(want);
    expect(openTo('france', 'Remote (EMEA)')).toBe(true);
    expect(otherRegion('kenya', 'Remote (Europe)')).toBe(true);
    // Two letters at the end are a US state or a country, and US places carry the names of others. Forms say from this
    // whether someone may work there, so what the city does not settle stays open (null).
    for (const [home, location, want] of [
      ['israel', 'Tel Aviv, IL', true],
      ['israel', 'Ashdod, IL', null],
      ['israel', 'Chicago, IL', false],
      ['usa', 'Tel Aviv, IL', false],
      ['usa', 'Peoria, IL', true],
      ['usa', 'Toronto, ON, CA', false],
      ['canada', 'Toronto, ON, CA', true],
      ['canada', 'San Diego, CA', false],
      ['canada', 'Fresno, CA', null],
      ['usa', 'Fresno, CA', true],
      ['usa', 'Ontario, CA', null],
      ['canada', 'Ontario, CA', null],
      ['usa', 'Bogotá, CO', false],
      ['colombia', 'Bogotá, CO', true],
      ['usa', 'Boulder, CO', true],
      ['usa', 'Buenos Aires, AR', false],
      ['germany', 'Berlin, DE', true],
      ['germany', 'Walldorf, DE', null],
      ['usa', 'Munich, DE', false],
      ['usa', 'Walldorf, DE', null],
      ['usa', 'Wilmington, DE', true],
      ['usa', 'Indianapolis, IN', true],
      ['usa', 'Pune, IN', false],
      ['usa', 'New Orleans, LA', true],
      ['usa', 'Eugene, OR', true],
      ['uk', 'Cambridge, MA', false],
      ['uk', 'US-MA-Cambridge', false],
      ['uk', 'Cambridge, UK', true],
      ['uk', 'London, UK, New York, NY', true],
      ['uk', 'New York, NY or London, UK', true],
      ['canada', 'Vancouver, Washington', false],
      ['canada', 'Vancouver, BC', true],
      ['australia', 'Melbourne, FL', false],
      ['georgia', 'Atlanta, Georgia', false],
      ['georgia', 'Savannah, Georgia', null],
      ['georgia', 'Tbilisi, Georgia', true],
      ['usa', 'Savannah, Georgia', true],
      ['usa', 'Tbilisi, Georgia', false],
      ['usa', 'Georgia', null],
      ['jersey', 'Newark, New Jersey', false],
      ['jersey', 'Remote - New Jersey', false],
      ['jersey', 'St Helier, Jersey', true],
      ['mexico', 'Santa Fe, New Mexico', false],
      ['mexico', 'Remote - US, Mexico', true],
      ['jamaica', 'Jamaica, NY', false],
      ['jamaica', 'Kingston, Jamaica', true],
      ['panama', 'Panama City, Florida', false],
      ['netherlands', 'Holland, MI', false],
      ['italy', 'Milan, MI, Italy', true],
      ['usa', 'Milan, MI, Italy', false],
      ['usa', 'US-CA-Menlo Park', true],
      ['usa', 'London, UK; Austin, TX', true],
    ] as const)
      expect([home, location, locatedIn(home, location)]).toEqual([home, location, want]);
    expect(sharedPapers('germany', 'Dublin, Ireland')).toBe(true);
    expect(sharedPapers('germany', 'Dublin, OH')).toBe(false);
    const all = countryList().map((c) => c.name);
    for (const c of [
      'India',
      'United States',
      'United Kingdom',
      'United Arab Emirates',
      'Singapore',
      'France',
      'Kenya',
    ])
      expect(all).toContain(c);
    for (const c of ['European Union', 'Antarctica', 'Eurozone']) expect(all).not.toContain(c);
    // Each name on the list is a home of its own.
    expect(new Set(all.map(homeOf)).size).toBe(all.length);
    // Where your own papers may be enough, "abroad" says nothing about a visa.
    for (const [home, location, want] of [
      ['germany', 'Paris', true],
      ['france', 'Madrid, Spain', true],
      ['germany', 'London', false],
      ['germany', 'New York', false],
      ['uk', 'Dublin, Ireland', true],
      ['ireland', 'London, UK', true],
      ['uk', 'Paris, France', false],
      ['australia', 'Auckland', true],
      ['new zealand', 'Sydney', true],
      ['usa', 'Toronto', false],
    ] as const)
      expect(sharedPapers(home, location), `${home}: ${location}`).toBe(want);
  });
});

it('reads a country by the two letters a page sends, and by the names saved before', async () => {
  const { countryFrom, countryList } = await import('./city-companies');
  const names = (...sent: unknown[]) => sent.map((v) => countryFrom(v)?.name ?? null);
  expect(names('IN', 'DE', ' US ', 'GB')).toEqual(['India', 'Germany', 'United States', 'United Kingdom']);
  expect(names('India', 'USA', 'UK', 'UAE', 'germany')).toEqual([
    ...['India', 'United States', 'United Kingdom', 'United Arab Emirates', 'Germany'],
  ]);
  const none = ['', 'Other', 'Atlantis', 'Europe', 'EU', 'AQ', 'ZZ', null, undefined, 7, {}];
  expect(names(...none)).toEqual(none.map(() => null));
  // Each country has two letters of its own, the ones in use ("GB" and not "UK").
  const all = countryList();
  expect(new Set(all.map((c) => c.code)).size).toBe(all.length);
  for (const c of all) expect(countryFrom(c.code), c.name).toBe(c);
});
