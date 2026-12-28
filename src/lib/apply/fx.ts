/** USD → other currencies at the ECB's reference rates. */
export type Rates = Record<string, number>;

// Codes as forms and postings write them, then names and places for the currencies RADAR's feed meets.
const CODE = /\b(USD|EUR|GBP|MXN|CAD|AUD|NZD|BRL|SGD|CHF|PLN|SEK|NOK|DKK|CZK|HUF|RON|JPY|ZAR|ILS|HKD)\b/;
const NAMED: [RegExp, string][] = [
  [/€|\beuros?\b/i, 'EUR'],
  [/\bpesos? mexicanos?\b|(?<!new )\bm[eé]xico\b/i, 'MXN'],
  [/\bcanad(a|ian)\b/i, 'CAD'],
  // "Calgary, AB" named no country and got a dollar figure (Neo Financial, 2026-12-10). Provinces stay case-sensitive.
  [/\b(toronto|vancouver|montr[eé]al|calgary|ottawa|edmonton|waterloo|winnipeg|qu[eé]bec)\b/i, 'CAD'],
  [/,\s*(AB|BC|ON|QC|MB|NS)\b/, 'CAD'],
  [/£|\bpounds?\b|\bsterling\b|\bunited kingdom\b|\bengland\b|\bscotland\b|\blondon\b/i, 'GBP'],
  [/\baustralia/i, 'AUD'],
  [/\bbra[sz]il|\breais\b/i, 'BRL'],
  [/\bsingapore\b/i, 'SGD'],
  [/\bswitzerland\b|\bswiss\b/i, 'CHF'],
  [/\bpoland\b|\bz[łl]oty/i, 'PLN'],
];

/** Countries paid in euros, by name as job locations write them. */
export const EURO_PLACE =
  /\b(germany|deutschland|france|spain|españa|italy|netherlands|ireland|portugal|belgium|austria|finland|greece|luxembourg|estonia|latvia|lithuania|slovakia|slovenia|croatia|malta|cyprus|berlin|munich|paris|madrid|barcelona|amsterdam|dublin|lisbon|milan|vienna|bulgaria|sofia|plovdiv|heidelberg|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|dusseldorf|leipzig|dresden|nuremberg|karlsruhe|rotterdam|utrecht|eindhoven|the hague|lyon|toulouse|marseille|nice|rome|turin|torino|bologna|valencia|seville|bilbao|porto|brussels|antwerp|ghent|helsinki|athens|tallinn|riga|vilnius|ljubljana|bratislava|zagreb|graz|salzburg|cork|galway)\b/i;

/** The currency a pay question or a place names ("Pesos Mexicanos", "in GBP", "Mexico City"), or null. Pure. */
export function currencyIn(text: string | null | undefined): string | null {
  const t = text || '';
  return CODE.exec(t)?.[1] ?? NAMED.find(([re]) => re.test(t))?.[1] ?? null;
}

// ponytail: per-instance memo (the prepare route is force-dynamic, so Next's fetch cache is off); a cold start
// fetches once more, which Frankfurter's free, keyless API takes in stride.
let memo: { at: number; rates: Rates } | null = null;

/** Today's USD rates from Frankfurter (ECB data, no key), kept for a day; null when the service is down. */
export async function usdRates(): Promise<Rates | null> {
  if (memo && Date.now() - memo.at < 86_400_000) return memo.rates;
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=USD', {
      cache: 'no-store',
      signal: AbortSignal.timeout(4_000),
    });
    const { rates } = res.ok ? ((await res.json()) as { rates?: Rates }) : {};
    if (rates) memo = { at: Date.now(), rates: { ...rates, USD: 1 } };
  } catch {
    // RADAR answers in dollars instead; the figure stays true, only the currency differs.
  }
  return memo?.rates ?? null;
}
