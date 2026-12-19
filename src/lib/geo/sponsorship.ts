// Jobs abroad that say the employer helps you move: a visa it sponsors, or relocation it pays for. Those stay in the
// main Discovery feed with a badge; other jobs abroad go to MAYBE (owner, 2026-12-20).

export type AbroadOffer = 'visa' | 'relocation';

const VISA =
  /\bvisa sponsorship (?:is )?(?:available|provided|offered|possible)\b|\bsponsorship (?:is )?(?:available|offered|provided)\b|\bwe (?:can |will |do )?sponsor (?:work )?visas?\b|\b(?:offer|provide)s? visa (?:sponsorship|support)\b|\bopen to (?:candidates|applicants) who (?:need|require) (?:visa )?sponsorship\b/i;
const RELOCATION =
  /\brelocation (?:support|assistance|package|bonus|help)\b|\brelocation (?:is )?(?:provided|offered|available|covered)\b|\bwill relocate\b|\b(?:offer|provide)s? relocation\b/i;
// A sentence that says no: "no sponsorship", "unable to sponsor", "must be authorized to work without sponsorship".
const NEGATIVE =
  /\b(?:no|not|unable|cannot|can't|won't|don't|do not|does not|without|never|isn't|is not)\b.{0,40}\b(?:sponsor|relocat)|\b(?:sponsor\w*|relocation)\b.{0,25}\b(?:no|not|none|n\/a|false|unavailable|isn't)\b/i;

/**
 * 'visa' or 'relocation' when a sentence of the JD (or the location) offers it and no part of that sentence says no.
 * A question ("Is visa sponsorship available?") offers nothing. Pure.
 */
export function abroadOffer(text: string): AbroadOffer | null {
  let relocation = false;
  for (const s of text.replace(/[’‘]/g, "'").split(/(?<=[\n.!?;•])/)) {
    if (s.trim().endsWith('?') || NEGATIVE.test(s)) continue;
    if (VISA.test(s)) return 'visa';
    if (RELOCATION.test(s)) relocation = true;
  }
  return relocation ? 'relocation' : null;
}
