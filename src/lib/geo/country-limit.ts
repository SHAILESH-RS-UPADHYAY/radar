// Remote jobs that only people in one country can take. Horace Mann's and Bridgeway's cards said just "Remote"; their
// forms ask for the right to work in the United States (2026-12-19). Read from the JD and the form's own questions.

import { homeOf, sharedPapers } from './city-companies';

/** Countries a posting names. "US" must be in capitals: "join us" is no country. */
const COUNTRIES: [name: string, as: RegExp][] = [
  ['India', /\bIndian?\b/g],
  ['the United States', /\bUnited States(?: of America)?\b|\bU\.S\.(?:A\.)?|\bUSA?\b/g],
  ['the United Kingdom', /\bUnited Kingdom\b|\bU\.K\.|\bUK\b|\bGreat Britain\b/g],
  ['Canada', /\bCanada\b/g],
  ['the EU', /\bEuropean Union\b|\bE\.U\.|\bEU\b|\bEEA\b/g],
  ['Germany', /\bGermany\b/g],
  ['France', /\bFrance\b/g],
  ['Spain', /\bSpain\b/g],
  ['the Netherlands', /\bNetherlands\b/g],
  ['Ireland', /\bIreland\b/g],
  ['Poland', /\bPoland\b/g],
  ['Switzerland', /\bSwitzerland\b/g],
  ['Australia', /\bAustralia\b/g],
  ['New Zealand', /\bNew Zealand\b/g],
  ['Singapore', /\bSingapore\b/g],
  ['Japan', /\bJapan\b/g],
  ['Brazil', /\bBrazil\b/g],
  ['Mexico', /\bMexico\b/g],
  ['Israel', /\bIsrael\b/g],
  ['the UAE', /\bUnited Arab Emirates\b|\bU\.A\.E\.|\bUAE\b/g],
];
const C = '@(\\d+)@';
const LIMITS = [
  `\\b(?:authori[sz]\\w*|eligib\\w+|right|permitted|entitled)\\b.{0,60}\\bwork\\b.{0,60}${C}`,
  `${C}.{0,20}\\bwork (?:authori[sz]ation|permit|visa)\\b`,
  `\\bmust\\b.{0,30}\\b(?:reside|live|be (?:a resident|(?:physically |currently )?(?:located|based|residing|living)))\\b.{0,40}${C}`,
  `\\b(?:open|available|limited|restricted) (?:only )?to\\b.{0,40}\\b(?:candidates|applicants|residents|people|individuals)\\b.{0,40}${C}`,
  `${C}[- ](?:residents |based )?only\\b`,
  `\\bremote (?:with)?in (?:the )?${C}`,
].map((r) => new RegExp(r, 'i'));
/** The employer offers a visa: a sentence of its own, never "Will you require sponsorship?" or "we do not sponsor". */
const SPONSORS =
  /\b(?:we|company|employer)\b.{0,40}\bsponsor|\b(?:visa|relocation and visa)\b.{0,20}\bsponsorship (?:is )?(?:available|offered|provided|possible)|\b(?:offer|provide)s?\b.{0,20}\bvisa (?:sponsorship|support)/i;
const NOT = /\b(?:not|unable|cannot|can't|won't|don't|no|never|without|you|your)\b/i;

/** The marks of the countries whose right to work a home gives: its own, and the EU's for a home in it. Kept per home. */
const marks = new Map<string, string[]>();
function marksOf(home: string): string[] {
  let own = marks.get(home);
  if (!own) {
    own = COUNTRIES.flatMap(([name], i) =>
      (name === 'the EU' ? sharedPapers(home, 'EU') : homeOf(name.replace(/^the /, '')) === home) ? [`@${i}@`] : [],
    );
    marks.set(home, own);
  }
  return own;
}

/** What countryLimit calls the countries whose right to work a home gives: "the United States"; "the EU", "Germany". */
export const ownLimits = (home: string): string[] =>
  marksOf(home).map((mark) => COUNTRIES[Number(mark.slice(1, -1))][0]);

/**
 * The country a candidate must have the right to work in, or null: none named, the home country too (`home`, see
 * homeOf), or a visa offered. Pure.
 */
export function countryLimit(text: string, home = 'india'): string | null {
  const own = marksOf(home);
  let t = text.replace(/[’‘]/g, "'");
  COUNTRIES.forEach(([, as], i) => (t = t.replace(as, `@${i}@`)));
  const sentences = t.split(/[\n.!?;]+/);
  if (sentences.some((s) => SPONSORS.test(s) && !NOT.test(s))) return null;
  for (const s of sentences) {
    if (own.some((mark) => s.includes(mark))) continue;
    for (const re of LIMITS) {
      const m = re.exec(s);
      if (m) return COUNTRIES[Number(m[1])][0];
    }
  }
  return null;
}
