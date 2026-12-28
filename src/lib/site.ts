// Public facts about the deployment, for metadata, robots.txt, the sitemap and the legal pages.

/** Canonical origin: NEXT_PUBLIC_SITE_URL, else Vercel's production domain, else local dev. */
export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '') ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '') ||
  'http://localhost:3000';

/** Contact address for privacy and terms questions; the pages omit the line when it is unset. */
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;

// What the pages say about how RADAR works. site.test.ts holds each one against the code that makes it true.
/** Hours between two scans (the server's crontab, listed in the README). */
export const SCAN_HOURS = 3;
/** Length of a job's vector (src/lib/ai/embeddings.ts). */
export const VECTOR_DIMS = 768;
/** What HACK does with a finished form (FUSE_SECONDS and declarationHold in extension/fill.js). */
export const SENDS_ITSELF =
  'A complete form is sent after 60 seconds unless you press HOLD. With a declaration in it, such as your right to work, it waits for SEND NOW.';

/** Pages anyone can visit, in sitemap order. */
export const PUBLIC_PATHS = [
  '/',
  '/briefing',
  '/briefing/find',
  '/briefing/match',
  '/briefing/apply',
  '/briefing/start',
  '/system',
  '/protocol',
  '/architecture',
  '/install',
  '/privacy',
  '/terms',
];
