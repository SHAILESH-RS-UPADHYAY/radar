// ============================
// RADAR — Which companies are really in which city
// ============================
// Two signals are combined by /api/companies:
//   1. LIVE  — companies whose scraped, currently-open jobs list this city (hard evidence, with counts)
//   2. KNOWN — the curated list below: well-established engineering offices / HQs in each city
// Only cities in this file get a KNOWN list; any other city still works through LIVE evidence.

/** Spellings that refer to the same city, used to match free-text job locations. */
const CITY_ALIASES: Record<string, string[]> = {
  Bangalore: ['bangalore', 'bengaluru', 'banglore', 'bangaluru'],
  Mumbai: ['mumbai', 'bombay', 'navi mumbai', 'thane'],
  Delhi: ['delhi', 'new delhi', 'ncr', 'delhi ncr'],
  Gurugram: ['gurugram', 'gurgaon'],
  Noida: ['noida', 'greater noida'],
  Hyderabad: ['hyderabad', 'secunderabad'],
  Chennai: ['chennai', 'madras'],
  Pune: ['pune'],
  Kolkata: ['kolkata', 'calcutta'],
  Ahmedabad: ['ahmedabad', 'gandhinagar'],
  Kochi: ['kochi', 'cochin'],
  Thiruvananthapuram: ['thiruvananthapuram', 'trivandrum'],
  Coimbatore: ['coimbatore'],
  Jaipur: ['jaipur'],
  // The tricity: one job market.
  Chandigarh: ['chandigarh', 'mohali', 'sas nagar', 'panchkula', 'zirakpur', 'kharar'],
  'San Francisco': ['san francisco', 'sf', 'bay area'],
  'New York': ['new york', 'nyc'],
  London: ['london'],
  Toronto: ['toronto'],
  Singapore: ['singapore'],
  Dubai: ['dubai'],
};

export function cityAliases(city: string): string[] {
  const key = Object.keys(CITY_ALIASES).find(
    (k) => k.toLowerCase() === city.trim().toLowerCase() || CITY_ALIASES[k].includes(city.trim().toLowerCase()),
  );
  return key ? CITY_ALIASES[key] : [city.trim().toLowerCase()];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A whole-word hit: "sf" in "San Francisco, SF" yes, in "transfer" no; "Pune / Remote" holds both segments. */
// One pattern per alias, built once: the dashboard tests every job against every city chip on each render.
const placePattern = new Map<string, RegExp>();
const hasPlace = (location: string, alias: string) => {
  let re = placePattern.get(alias);
  if (!re) placePattern.set(alias, (re = new RegExp(`(^|[^a-z])${escape(alias)}($|[^a-z])`)));
  return re.test(location);
};

// "NCR" is Delhi's region and Metro Manila's too: "Taguig, NCR, Philippines" was read as Delhi, scored as one of your
// cities and saved to the Vault (Dec 2026). A location that names the Philippines is read without its NCR.
const MANILA =
  /\b(philippines|manila|taguig|makati|quezon|pasig|mandaluyong|pasay|muntinlupa|para[nñ]aque|caloocan)\b|,\s*ph\s*$/;
/** A job location in lower case, as placeFit and locatedInIndia read it. */
const lowered = (location: string | null | undefined) => {
  const loc = (location || '').toLowerCase();
  return MANILA.test(loc) ? loc.replace(/(^|[^a-z])ncr($|[^a-z])/g, '$1$2') : loc;
};

export type PlaceFit =
  { kind: 'any' } | { kind: 'city'; city: string } | { kind: 'remote'; wanted: boolean } | { kind: 'elsewhere' };

/** "Worldwide" in your places means anywhere at all: no job is outside it. */
/** Typos count too: a saved "Worldwie" made a city chip with no jobs (Dec 2026). */
export const isAnywhere = (place: string) =>
  /^(world\s?\w*|anywhere|any\s?where|global|everywhere)$/i.test(place.trim());

/**
 * A places list as it is saved and shown: any spelling of "worldwide" becomes "Worldwide", and a place named twice is
 * kept once. The box takes free text, so a mistyped "Worldwie" used to be stored and shown as typed.
 */
export function tidyPlaces(places: string[]): string[] {
  const seen = new Set<string>();
  return places
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (/^world\s?\w*$/i.test(p) ? 'Worldwide' : p))
    .filter((p) => !seen.has(p.toLowerCase()) && !!seen.add(p.toLowerCase()));
}

/**
 * Where a job sits relative to your places: cities, onboarding's regions ("India", "Europe"), "Worldwide" for
 * anywhere at all, and "Remote" for remote roles being wanted. Shared by scoring and the dashboard's location
 * filter so both read locations the same way.
 */
export function placeFit(cities: string[], location: string | null | undefined, workType?: string | null): PlaceFit {
  const wanted = cities.map((c) => c.trim()).filter(Boolean);
  if (!wanted.length) return { kind: 'any' };
  const loc = lowered(location);
  const places = wanted.filter((c) => c.toLowerCase() !== 'remote' && !isAnywhere(c));
  const city = places.find((c) => {
    const region = regionOf(c);
    return region ? REGIONS[region](loc) : cityAliases(c).some((alias) => hasPlace(loc, alias));
  });
  if (city) return { kind: 'city', city };
  if (wanted.some(isAnywhere)) return { kind: 'any' };
  // A location of just "Anywhere" (no work type given) is a remote role too.
  if (workType === 'remote' || hasPlace(loc, 'remote') || /^anywhere\b/.test(loc)) {
    const open = /\b(worldwide|global|anywhere|international)\b/.test(loc);
    // Remote, but only for people in places abroad ("Remote (United States)", "Remote (Germany, Portugal)") while every
    // place of yours is in India: not a job you can take from home, so it counts as elsewhere.
    // A list that includes a region India is part of ("Remote (Europe, LATAM, APAC)") is still open to you.
    if (
      places.length &&
      locatedInIndia(location) === false &&
      !open &&
      !/\b(apac|asia)\b/.test(loc) &&
      places.every((c) => locatedInIndia(c) === true)
    )
      return { kind: 'elsewhere' };
    // The same for the regions you picked: "Remote (Germany)" is not yours when you chose USA and UK. Your cities
    // count through their country, so "Remote (India)" stays open to someone with Pune beside USA, and a role open
    // to a whole region ("Remote (Europe)") is open to every country in it.
    const picked = places.some((c) => regionOf(c));
    if (picked && !open) {
      const here = (r: string) => places.some((c) => REGIONS[r](c.toLowerCase()));
      const known = places.every((c) => regionOf(c) || COUNTRIES.some((r) => REGIONS[r](c.toLowerCase())));
      const yours =
        COUNTRIES.some((r) => REGIONS[r](loc) && here(r)) ||
        Object.keys(WHOLE_REGION).some((r) => WHOLE_REGION[r].test(loc) && here(r));
      if (known && !yours && REGION_KEYS.some((r) => REGIONS[r](loc))) return { kind: 'elsewhere' };
    }
    // Regions come from onboarding's remote and anywhere work models: remote roles are what you asked for.
    return { kind: 'remote', wanted: picked || wanted.some((c) => c.toLowerCase() === 'remote') };
  }
  return { kind: 'elsewhere' };
}

const COUNTRY_ONLY = /^\s*(india|in|ind|pan[ -]india|anywhere in india)\s*$/i;

/**
 * Autopilot's strict city: a job counts only in one of your cities or regions, as a remote role (if you allow remote)
 * or, when you allow it, a posting that names only the country you live in ("India", `home`). Unlike placeFit, nothing
 * else gets through, except that "Worldwide" takes a job anywhere.
 */
export function inStrictCity(
  cities: string[],
  location: string | null | undefined,
  workType: string | null | undefined,
  opts: { remote: boolean; countryOnly: boolean },
  home = 'india',
): boolean {
  if (cities.some(isAnywhere)) return true;
  const fit = placeFit(cities, location, workType);
  if (fit.kind === 'city') return true;
  if (fit.kind === 'remote') return opts.remote;
  if (!opts.countryOnly || !location) return false;
  return home === 'india' ? COUNTRY_ONLY.test(location) : isCountry(location) && homeOf(location) === home;
}

/** A city RADAR knows by name or alias ("Gurgaon", "Bengaluru", "SF"). */
export const isKnownCity = (name: string) => {
  const lower = name.trim().toLowerCase();
  return Object.entries(CITY_ALIASES).some(([k, aliases]) => k.toLowerCase() === lower || aliases.includes(lower));
};

const FOREIGN_CITIES = new Set(['San Francisco', 'New York', 'London', 'Toronto', 'Singapore', 'Dubai']);
const INDIA_PLACES =
  /\b(india|bharat|karnataka|maharashtra|telangana|tamil nadu|haryana|uttar pradesh|kerala|gujarat|west bengal|punjab|rajasthan|madhya pradesh|odisha|andhra pradesh|goa|indore|lucknow|bhubaneswar|nagpur|mysuru|mysore|visakhapatnam|vizag|surat|vadodara|bhopal|patna|mangaluru|mangalore|trichy|tiruchirappalli|dehradun|nashik|madurai|guwahati|assam|jharkhand|chhattisgarh|ranchi|raipur|vijayawada|kozhikode|calicut|rajkot|ludhiana|amritsar|jodhpur|udaipur|hubli|hubballi|belgaum|belagavi|faridabad|ghaziabad|bihar|uttarakhand|himachal pradesh|chandigarh)\b/;
// Words that name nowhere in particular. They split a location too: "Remote (APAC)" says nothing, "Remote (United
// States)" names a place.
const NOWHERE_IN_PARTICULAR =
  /\b(remote|anywhere|worldwide|global|international|multiple locations?|various|flexible|hybrid|on-?site|work from home|wfh|apac|asia[- ]pacific|asia|(?:location )?not specified|unspecified|tbd|to be determined|n\/a|jobs?|locations?)\b/g;
// Every alias of every Indian city in one pattern, built once: this runs for each job on every scan and render.
const INDIAN_CITY = new RegExp(
  `(^|[^a-z])(${Object.keys(CITY_ALIASES)
    .filter((k) => !FOREIGN_CITIES.has(k))
    .flatMap((k) => CITY_ALIASES[k])
    .map(escape)
    .join('|')})($|[^a-z])`,
);

/**
 * Whether a job's location is in India: true, false (a place abroad), or null when it does not say ("Remote",
 * "Anywhere", empty). Indian cities count by any alias; "IN" works as a trailing country code.
 */
export function locatedInIndia(location: string | null | undefined): boolean | null {
  const loc = lowered(location);
  if (INDIA_PLACES.test(loc) || /,\s*in\s*$/.test(loc) || INDIAN_CITY.test(loc)) return true;
  const rest = loc
    .replace(/[()[\]]/g, ' ')
    .replace(NOWHERE_IN_PARTICULAR, ',')
    .split(/[,;/|·•]+|\s+(?:or|and)\s+/)
    .map((p) => p.replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, ''))
    .filter(Boolean);
  return rest.length ? false : null;
}

// ---- Regions ----
// Onboarding's remote regions (REMOTE_REGIONS) are wider than a city, and a job location names them in many ways:
// "Hawthorne, CA", "US-CA-Menlo Park", "London, , United Kingdom", "Remote - EMEA". Each region is the countries,
// states and largest cities that say a job is there.
// ponytail: a hand list. A small town with no country beside it ("Espoo" is here, "Tampere" is not) reads as nowhere
// known, so the job counts as outside the region. Add names as they show up; past a few hundred, use a gazetteer.
const words = (alternatives: string) => new RegExp(`(^|[^a-z])(${alternatives})($|[^a-z])`);
const US_STATES =
  'alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|wisconsin|wyoming';
const USA = words(
  `united states|usa|u\\.s\\.a?\\.?|us|north america|${US_STATES}|new york|nyc|san francisco|sf|bay area|los angeles|seattle|boston|austin|chicago|denver|atlanta|dallas|houston|miami|san diego|san jose|palo alto|mountain view|sunnyvale|menlo park|santa clara|redmond|portland|phoenix|philadelphia|pittsburgh|detroit|minneapolis|salt lake city|raleigh|nashville|las vegas`,
);
// Two-letter states only after a comma or dash ("Austin, TX", "US-CA-Menlo Park"). DE, IN, LA, ME and OR are left
// out: they are also Germany, India and plain words.
const US_STATE =
  /[,-]\s*(al|ak|az|ar|ca|co|ct|fl|ga|hi|ia|id|il|ks|ky|ma|md|mi|mn|mo|ms|mt|nc|nd|ne|nh|nj|nm|nv|ny|oh|ok|pa|ri|sc|sd|tn|tx|ut|va|vt|wa|wi|wv|wy|dc)($|[^a-z])/;
const UK = words(
  'united kingdom|uk|u\\.k\\.?|great britain|britain|england|scotland|wales|northern ireland|london|manchester|edinburgh|glasgow|cambridge|oxford|bristol|leeds|birmingham|belfast|cardiff|liverpool|sheffield|nottingham',
);
const CANADA = words(
  'canada|north america|ontario|quebec|québec|british columbia|alberta|manitoba|nova scotia|toronto|vancouver|montreal|montréal|ottawa|calgary|edmonton|waterloo|kitchener|winnipeg|halifax',
);
const AUSTRALIA = words('australia|new south wales|nsw|queensland|sydney|melbourne|brisbane|perth|adelaide|canberra');
const NEW_ZEALAND = words('new zealand|nz|auckland|wellington|christchurch');
const GERMANY = words(
  'germany|deutschland|berlin|munich|münchen|muenchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|dusseldorf|leipzig|dresden|nuremberg|karlsruhe|bonn|heidelberg|potsdam',
);
const SINGAPORE = words('singapore');
const UAE = words('uae|u\\.a\\.e\\.?|united arab emirates|dubai|abu dhabi|sharjah');
const EUROPE = words(
  'europe|european union|eu|emea|eea|dach|nordics|france|paris|lyon|toulouse|netherlands|holland|amsterdam|rotterdam|utrecht|eindhoven|the hague|spain|madrid|barcelona|valencia|portugal|lisbon|porto|italy|milan|rome|turin|ireland|dublin|sweden|stockholm|gothenburg|malmö|malmo|denmark|copenhagen|aarhus|norway|oslo|finland|helsinki|espoo|poland|warsaw|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|switzerland|zurich|zürich|geneva|lausanne|bern|basel|austria|vienna|belgium|brussels|antwerp|ghent|czechia|czech republic|prague|brno|estonia|tallinn|latvia|riga|lithuania|vilnius|greece|athens|romania|bucharest|hungary|budapest|bulgaria|sofia|serbia|belgrade|croatia|zagreb|slovenia|ljubljana|slovakia|bratislava|ukraine|kyiv|luxembourg|iceland|reykjavik|malta|cyprus',
);
const APAC = words(
  'apac|asia|japan|tokyo|osaka|china|shanghai|beijing|shenzhen|hong kong|taiwan|taipei|south korea|korea|seoul|thailand|bangkok|vietnam|hanoi|ho chi minh|indonesia|jakarta|malaysia|kuala lumpur|philippines|manila|pakistan|karachi|lahore|bangladesh|dhaka|sri lanka|colombo|nepal|kathmandu',
);
const LATAM = words(
  'latam|latin america|south america|central america|brazil|brasil|são paulo|sao paulo|rio de janeiro|belo horizonte|mexico|méxico|guadalajara|monterrey|argentina|buenos aires|colombia|bogotá|bogota|medellín|medellin|chile|santiago|peru|lima|uruguay|montevideo|costa rica|ecuador|bolivia|paraguay|venezuela|panama|guatemala|dominican republic',
);
const inIndia = (loc: string) => locatedInIndia(loc) === true;
const inUk = (loc: string) => UK.test(loc);
const inGermany = (loc: string) => GERMANY.test(loc);
const inSingapore = (loc: string) => SINGAPORE.test(loc);
const inAustralia = (loc: string) => AUSTRALIA.test(loc);
const inNewZealand = (loc: string) => NEW_ZEALAND.test(loc);
/** Whether a lowercase location is inside each region; a country is also inside the region it belongs to. */
const REGIONS: Record<string, (loc: string) => boolean> = {
  india: inIndia,
  usa: (loc) => USA.test(loc) || US_STATE.test(loc),
  uk: inUk,
  canada: (loc) => CANADA.test(loc),
  australia: inAustralia,
  'new zealand': inNewZealand,
  germany: inGermany,
  singapore: inSingapore,
  uae: (loc) => UAE.test(loc),
  europe: (loc) => EUROPE.test(loc) || inUk(loc) || inGermany(loc),
  'asia & pacific': (loc) =>
    APAC.test(loc) || inIndia(loc) || inSingapore(loc) || inAustralia(loc) || inNewZealand(loc),
  'latin america': (loc) => LATAM.test(loc),
};
const REGION_KEYS = Object.keys(REGIONS);
const COUNTRIES = ['india', 'usa', 'uk', 'canada', 'australia', 'new zealand', 'germany', 'singapore', 'uae'];
// A location that names the region itself, not one country in it: "Remote (EMEA)" is open to all of Europe.
const WHOLE_REGION: Record<string, RegExp> = {
  europe: /\b(europe|european union|eu|emea|eea)\b/,
  'asia & pacific': /\b(apac|asia)\b/,
  'latin america': /\b(latam|latin america|south america|central america)\b/,
};
// Other ways people type a region in Settings.
const REGION_NAMES: Record<string, string> = {
  us: 'usa',
  'united states': 'usa',
  'united states of america': 'usa',
  'united kingdom': 'uk',
  britain: 'uk',
  'united arab emirates': 'uae',
  eu: 'europe',
  apac: 'asia & pacific',
  asia: 'asia & pacific',
  'asia pacific': 'asia & pacific',
  latam: 'latin america',
};

/** The region one of your places names ("India", "Asia & Pacific", "US"), or null for a city. */
export function regionOf(place: string): string | null {
  const name = place.trim().toLowerCase();
  const key = REGION_NAMES[name] ?? name;
  return key in REGIONS ? key : null;
}

/** An account's home: one of the countries above ("United States" is "usa"), else any country's own name in small letters. India when it names none. */
export function homeOf(country: string | null | undefined): string {
  const name = String(country || '').trim();
  const key = regionOf(name);
  if (key) return COUNTRIES.includes(key) ? key : 'india';
  return countries().has(name.toLowerCase()) && !NO_HOME.test(name) ? name.toLowerCase() : 'india';
}

// What job locations call a country whose name in the platform's list is another one.
const ALSO: Record<string, string[]> = {
  türkiye: ['turkey'],
  czechia: ['czech republic'],
  netherlands: ['holland'],
  'south korea': ['korea'],
  'hong kong sar china': ['hong kong'],
  'macao sar china': ['macao', 'macau'],
  'myanmar (burma)': ['myanmar', 'burma'],
  'bosnia & herzegovina': ['bosnia'],
  'côte d’ivoire': ['ivory coast', "cote d'ivoire"],
};

// ---- Two letters at the end ----
// "IL" is Illinois and Israel, "CA" California and Canada, and "Georgia" is both. Forms say from a place whether someone
// may work there, so a state is read with the city before it, and what the city does not settle is left open.
const STATE =
  /^(al|ak|az|ar|ca|co|ct|dc|de|fl|ga|hi|ia|id|il|in|ks|ky|la|ma|md|me|mi|mn|mo|ms|mt|nc|nd|ne|nh|nj|nm|nv|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|va|vt|wa|wi|wv|wy|ny)$/;
/** New York is left out: "Toronto, New York" is a list of two cities. */
const STATE_NAME = new RegExp(`^(${US_STATES}|georgia)$`);
const GEORGIAN = words('tbilisi|batumi|kutaisi');
/** Cities of the countries whose two letters are a state's as well. ponytail: the big ones; add names as they show up. */
const CITIES_OF: Record<string, RegExp> = {
  ca: CANADA,
  de: GERMANY,
  in: INDIAN_CITY,
  ar: words('buenos aires|c[oó]rdoba|rosario|mendoza|la plata|caba'),
  co: words('bogot[aá]|medell[ií]n|cali|barranquilla|cartagena|bucaramanga'),
  id: words('jakarta|bandung|surabaya|bali|denpasar|yogyakarta|tangerang|batam'),
  il: words(
    "tel[- ]aviv(?:-yafo)?|jerusalem|haifa|herzliya|ramat[- ]gan|petah?[- ]tikva|netanya|ra'?anana|be'?er[- ]sheva|rehovot|hod hasharon|kfar saba|yokneam|holon|bnei brak|givatayim|rosh haayin",
  ),
  ma: words('casablanca|rabat|marrake(?:ch|sh)|tang(?:ier|er)|agadir'),
  md: words('chi[sș]in[aă]u'),
  mt: words("valletta|sliema|birkirkara|gzira|msida|st\\.? julian'?s"),
  pa: words('panam[aá](?: city)?'),
  tn: words('tunis|sfax|sousse'),
};
/** The two states above whose letters are those of a large job market: a town there is named by its state only here. */
const TOWN_IN: Record<string, RegExp> = {
  de: words('wilmington|dover|newark|new castle'),
  in: words('indianapolis|fort wayne|carmel|fishers|bloomington|south bend|evansville|lafayette'),
};

/** A location with every US state said as "usa" and every country's letters as its name. `open`: a part is unsettled. */
function settled(location: string, home: string): { loc: string; open: boolean } {
  let open = false;
  const part = (text: string) => {
    const all = text
      .split(',')
      .map((p) => p.replace(/[()]/g, ' ').trim())
      .filter(Boolean);
    const said: string[] = [];
    all.forEach((p, i) => {
      const code = i > 0 && STATE.test(p);
      const before = all.slice(0, i).join(', ');
      if (!code && !STATE_NAME.test(p)) return void said.push(p);
      if (p === 'georgia' && (GEORGIAN.test(before) || all.length === 1)) {
        open ||= all.length === 1 && home === 'usa';
        return void said.push(p);
      }
      // "Milan, MI, Italy": letters before the name of another country are a province of it.
      if (code && all.slice(i + 1).some((next) => isCountry(next) && regionOf(next) !== 'usa')) return;
      const country = code ? countryList().find((c) => c.code.toLowerCase() === p) : undefined;
      const california = p === 'ca' && before === 'ontario';
      if (country && CITIES_OF[p]?.test(before) && !california) return void said.push(country.name.toLowerCase());
      const known = USA.test(before) || TOWN_IN[p]?.test(before);
      const own = p === 'georgia' ? home === p : !!country && homeOf(country.name) === home;
      const either = !known && (own || (home === 'usa' && (california || p in TOWN_IN)));
      said.pop();
      if (either) open = true;
      else said.push('usa');
    });
    return said.join(', ');
  };
  const loc = location
    .replace(/\bnew (jersey|mexico)\b/g, 'wyoming') // any other state: these two hold a country's name
    .replace(/\bus-[a-z]{2}-[^,;|/]*/g, 'usa')
    .split(/([;|/•]|\s(?:or|and)\s)/)
    .map((text, i) => (i % 2 ? text : part(text)))
    .join('');
  return { loc, open };
}

/** locatedInIndia for any home: true, false (a place in another country), or null when the location names no place. */
export function locatedIn(home: string, location: string | null | undefined): boolean | null {
  const india = locatedInIndia(location);
  if (home === 'india') return india;
  const { loc, open } = settled(lowered(location), home);
  const listed = home in REGIONS;
  if (listed ? REGIONS[home](loc) : [home, ...(ALSO[home] || [])].some((n) => hasPlace(loc, n))) return true;
  if (open) return null;
  if (india !== false) return india ? false : null;
  // A home whose cities are not listed above: "Paris" alone may well be in France. Abroad is only what names another
  // country, or a part of the world the home is not in.
  return listed ||
    COUNTRIES.some((r) => REGIONS[r](loc)) ||
    Object.keys(WHOLE_REGION).some((r) => REGIONS[r](loc) && !REGIONS[r](home)) ||
    loc.split(/[,;/|()–—-]+/).some((p) => isCountry(p) && !openTo(home, p))
    ? false
    : null;
}

const EEA = new Set(
  'austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary iceland ireland italy latvia liechtenstein lithuania luxembourg malta netherlands norway poland portugal romania slovakia slovenia spain sweden switzerland'.split(
    ' ',
  ),
);
const IRELAND = words('ireland|dublin|cork|galway|limerick');
/**
 * A place abroad where the papers you have at home may be enough to work: inside the EU and its neighbours, Ireland and
 * the UK, Australia and New Zealand. "Abroad" says nothing about a visa there, so your own answer counts.
 */
export function sharedPapers(home: string, location: string | null | undefined): boolean {
  const { loc } = settled(lowered(location), home);
  return (
    (EEA.has(home) && REGIONS.europe(loc) && !inUk(loc)) ||
    (home === 'ireland' && inUk(loc)) ||
    (home === 'uk' && IRELAND.test(loc)) ||
    (home === 'australia' && inNewZealand(loc)) ||
    (home === 'new zealand' && inAustralia(loc))
  );
}

/** A location open to the home country without naming it: "Worldwide", or its whole region ("Remote, EMEA"). */
export const openTo = (home: string, location: string | null | undefined) =>
  /\b(anywhere|worldwide|global)\b/.test(lowered(location)) ||
  Object.keys(WHOLE_REGION).some((r) => WHOLE_REGION[r].test(lowered(location)) && REGIONS[r](home));

/** A location that names a whole region the home country is not in: "Remote (APAC)" for a home in Germany. */
export const otherRegion = (home: string, location: string | null | undefined) =>
  Object.keys(WHOLE_REGION).some((r) => WHOLE_REGION[r].test(lowered(location)) && !REGIONS[r](home));

export function canonicalCity(city: string): string {
  const lower = city.trim().toLowerCase();
  const cities = Object.keys(CITY_ALIASES);
  return (
    cities.find((k) => k.toLowerCase() === lower || CITY_ALIASES[k].includes(lower)) ||
    // "New York City", "San Francisco Bay Area": the city whose name it holds, as placeFit reads it.
    cities.find((k) => CITY_ALIASES[k].some((alias) => hasPlace(lower, alias))) ||
    city.trim()
  );
}

/** Two letters ("DE") and the name this platform gives them ("Germany"; an older one says Turkey for Türkiye). */
export type Country = { code: string; name: string };
let countryNames: Map<string, Country> | undefined;
/** The world's countries, by the platform's own name in small letters. */
function countries(): Map<string, Country> {
  if (!countryNames) {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    countryNames = new Map();
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const region = String.fromCharCode(a, b);
        const name = names.of(region);
        // "UK" has a name too: Locale gives the letters in use, "GB".
        const code = new Intl.Locale('und', { region }).region!;
        if (name && name !== region && name !== 'Unknown Region') countryNames.set(name.toLowerCase(), { code, name });
      }
  }
  return countryNames;
}
/** Names in that list nobody lives in, or that are no country. */
const NO_HOME =
  /^(european union|eurozone|united nations|outlying oceania|pseudo-|antarctica|bouvet|british indian|clipperton|diego garcia|french southern|heard|south georgia|u\.s\. outlying)/i;
let homes: Country[] | undefined;
/** The countries a person can choose as their home, in order. Each one is a home of its own (homeOf). */
export const countryList = (): Country[] =>
  (homes ??= [...countries().values()]
    .filter((c) => !NO_HOME.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name)));

/** The country a page sent or RADAR saved, by its two letters or a name ("DE", "Germany", "USA"). Null for none. */
export function countryFrom(sent: unknown): Country | null {
  const text = String(sent ?? '').trim();
  const home = homeOf(text);
  // homeOf says India for what it does not know.
  const known = home !== 'india' || text.toLowerCase() === home;
  return countryList().find((c) => c.code === text || (known && homeOf(c.name) === home)) ?? null;
}

/** A country ("Poland", "United States", "US") and not a city: the platform's own region names, or RADAR's regions. */
export const isCountry = (place: string): boolean =>
  // Singapore and Dubai are cities first.
  !isKnownCity(place) && (countries().has(place.trim().toLowerCase()) || regionOf(place) !== null);

type Tier = 'MNC' | 'Growth' | 'Startup';

// Engineering offices / headquarters that are publicly established in each city.
const KNOWN: Record<string, Record<Tier, string[]>> = {
  Bangalore: {
    MNC: [
      'Google',
      'Microsoft',
      'Amazon',
      'Apple',
      'Adobe',
      'Oracle',
      'Intel',
      'Cisco',
      'NVIDIA',
      'Salesforce',
      'SAP',
      'IBM',
      'Goldman Sachs',
      'JPMorgan Chase',
      'Walmart Global Tech',
      'Target',
      'Uber',
      'Atlassian',
      'Qualcomm',
      'Samsung R&D',
      'Texas Instruments',
      'VMware',
      'Infosys',
      'Wipro',
      'Stripe',
      'Visa',
      'LinkedIn',
      'Intuit',
      'ServiceNow',
      'Mastercard',
    ],
    Growth: [
      'Flipkart',
      'Swiggy',
      'Razorpay',
      'CRED',
      'Zerodha',
      'PhonePe',
      'Meesho',
      'Groww',
      'ShareChat',
      'Postman',
      'Dunzo',
      'Udaan',
      'Ola',
      'BrowserStack',
      'InMobi',
      'Myntra',
    ],
    Startup: ['Sarvam AI', 'Krutrim', 'Jupiter', 'Slice', 'Hasura', 'Dukaan', 'Instahyre', 'Navi', 'Setu', 'Fi Money'],
  },
  Hyderabad: {
    MNC: [
      'Microsoft',
      'Google',
      'Amazon',
      'Apple',
      'Meta',
      'Salesforce',
      'Oracle',
      'Qualcomm',
      'Deloitte',
      'ServiceNow',
      'Uber',
      'Novartis',
      'JPMorgan Chase',
      'Goldman Sachs',
      'Intel',
      'AMD',
      'Micron',
      'Wells Fargo',
      'Infosys',
      'TCS',
    ],
    Growth: ['Darwinbox', 'Keka', 'Swiggy'],
    Startup: ['Skyroot Aerospace'],
  },
  Gurugram: {
    MNC: [
      'Google',
      'Microsoft',
      'Amazon',
      'Meta',
      'American Express',
      'Deloitte',
      'Accenture',
      'Samsung R&D',
      'Adobe',
      'Mastercard',
      'Uber',
      'Airbnb',
      'Expedia',
    ],
    Growth: ['Zomato', 'Urban Company', 'PolicyBazaar', 'MakeMyTrip', 'Cars24', 'Delhivery', 'Info Edge', 'Blinkit'],
    Startup: ['Spinny'],
  },
  Noida: {
    MNC: ['Adobe', 'Microsoft', 'Samsung R&D', 'Qualcomm', 'Cadence', 'HCLTech', 'Barclays'],
    Growth: ['Paytm', 'Info Edge', 'PW (Physics Wallah)'],
    Startup: ['Appinventiv', 'Classplus'],
  },
  Delhi: {
    MNC: ['Google', 'Microsoft', 'Amazon', 'Adobe', 'Samsung R&D'],
    Growth: ['Lenskart', 'Zomato', 'OYO', 'Delhivery'],
    Startup: [],
  },
  Mumbai: {
    MNC: [
      'Google',
      'Amazon',
      'Microsoft',
      'JPMorgan Chase',
      'Morgan Stanley',
      'Goldman Sachs',
      'Deutsche Bank',
      'Barclays',
      'Accenture',
      'Netflix',
      'Spotify',
      'TCS',
      'Reliance Jio',
    ],
    Growth: ['BrowserStack', 'Dream11', 'Nykaa', 'Upstox', 'CleverTap', 'Zepto', 'Haptik'],
    Startup: [],
  },
  Pune: {
    MNC: [
      'Microsoft',
      'Amazon',
      'Google',
      'Barclays',
      'Mastercard',
      'Deutsche Bank',
      'Persistent Systems',
      'Infosys',
      'TCS',
      'Siemens',
      'Bajaj Finserv',
      'NVIDIA',
      'Eaton',
    ],
    Growth: ['Druva', 'PubMatic', 'FirstCry'],
    Startup: [],
  },
  Chennai: {
    MNC: ['Amazon', 'PayPal', 'Microsoft', 'Walmart Global Tech', 'Cognizant', 'TCS', 'Infosys', 'Ford'],
    Growth: ['Freshworks', 'Zoho', 'Chargebee', 'Rocketlane'],
    Startup: ['Kissflow'],
  },
  Kolkata: { MNC: ['TCS', 'Cognizant', 'Accenture', 'IBM', 'PwC'], Growth: [], Startup: [] },
  Ahmedabad: { MNC: ['TCS', 'Infosys'], Growth: [], Startup: [] },
  Kochi: { MNC: ['EY', 'IBM', 'UST'], Growth: [], Startup: [] },
  Thiruvananthapuram: { MNC: ['UST', 'TCS', 'Infosys'], Growth: [], Startup: [] },
  Coimbatore: { MNC: ['Cognizant', 'Bosch'], Growth: [], Startup: [] },
  Jaipur: { MNC: ['Genpact'], Growth: [], Startup: [] },
  Chandigarh: { MNC: ['Infosys'], Growth: [], Startup: [] },
};

export interface KnownCompany {
  name: string;
  tier: Tier;
  city: string;
}

export function knownCompaniesIn(cities: string[]): KnownCompany[] {
  const out = new Map<string, KnownCompany>();
  for (const raw of cities) {
    const city = canonicalCity(raw);
    const entry = KNOWN[city];
    if (!entry) continue;
    for (const tier of ['MNC', 'Growth', 'Startup'] as Tier[]) {
      for (const name of entry[tier]) if (!out.has(name)) out.set(name, { name, tier, city });
    }
  }
  return [...out.values()];
}
