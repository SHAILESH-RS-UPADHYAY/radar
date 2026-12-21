// A job link shared to RADAR (phone share sheet, or the Assist bookmarklet) → your match for that job.

/** The first http(s) link in what was shared, without its query and fragment. Pure. */
export function sharedLink(...parts: (string | null | undefined)[]): string | null {
  const m = parts
    .filter(Boolean)
    .join(' ')
    .match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0].replace(/[).,;]+$/, ''));
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}
