// The one-time code an employer emails before it accepts an application (Greenhouse: "Copy and paste this code into
// the security code field on your application: Ab3dE9fG"), read from the mail RADAR already has read access to.

/** The code in a security / verification email, or null. Pure. */
export function extractSecurityCode(subject: string, text: string): string | null {
  const body = text
    .replace(/<[^<>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
  const greenhouse = /security code field[^:]{0,80}:\s*([A-Za-z0-9]{6,12})\b/i.exec(body);
  if (greenhouse) return greenhouse[1];
  if (!/\b(security|verification|one[- ]time|confirmation) code\b/i.test(subject + ' ' + body)) return null;
  // "Your verification code is 482913" / "code: 482913": the code right after the word, with a digit in it.
  const generic = /\bcode\b(?:\s+is)?\s*[:\-]?\s*([A-Za-z0-9]{4,12})\b/gi;
  for (const m of body.matchAll(generic)) if (/\d/.test(m[1])) return m[1];
  return null;
}

/** The Gmail search for recent code emails. */
export const CODE_QUERY =
  'newer_than:1d (subject:"security code" OR subject:"verification code" OR subject:"one-time code" OR "security code field")';
