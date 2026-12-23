/** One line of what an application form held when it was sent. */
export interface SentAnswer {
  q: string;
  a: string;
}

export const MAX_SENT = 80;

// Never kept, whatever the extension sends: anything that reads like a secret or a government ID.
export const SECRET =
  /password|passcode|otp|one[- ]time|captcha|cvv|card number|aadhaa?r|\bpan\b|ssn|social security|passport/i;

/** The extension's snapshot made safe to keep: trimmed, capped, secrets and blanks dropped. Pure. */
export function cleanSent(input: unknown): SentAnswer[] {
  if (!Array.isArray(input)) return [];
  const out: SentAnswer[] = [];
  for (const item of input as { q?: unknown; a?: unknown }[]) {
    const q = typeof item?.q === 'string' ? item.q.trim().slice(0, 300) : '';
    const a = typeof item?.a === 'string' ? item.a.trim().slice(0, 4000) : '';
    if (q && a && !SECRET.test(q)) out.push({ q, a });
    if (out.length === MAX_SENT) break;
  }
  return out;
}
