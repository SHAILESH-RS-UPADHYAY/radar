// Your own public pages, read before a form question is left to you: your GitHub profile (bio, repos, profile README)
// and your portfolio. LinkedIn is not read: it allows no automated visits, and shows a sign-in page to anyone else.

import { githubUser, type GithubRepo } from '@/lib/integrations/github';
import { publicPage } from '@/lib/net/public';
import { JOB_SPECIFIC, learnKey } from '@/lib/validate';
import { aiTrap, FOLLOW_UP, isPayQ, NEVER_NAME, PERSONAL, START_QUESTION, YES_NO_QUESTION, YOUR_CALL } from './answers';
import type { FilledField } from './answers';

const DAY = 86_400_000;
const MAX_TEXT = 6000;

/** One of your pages and where it was found, '' when the site says no. You typed the address: see net/public.ts. */
async function read(address: string) {
  const { status, url, text } = await publicPage(address, {
    headers: () => ({ 'user-agent': 'Mozilla/5.0 (compatible; form-helper)' }),
    signal: AbortSignal.timeout(8000),
  });
  return { url, text: status === 200 ? text : '' };
}

/**
 * The words of a page, or of a README: no tags, scripts or badges. The owner's pages (`own`) leave out a line that
 * names an employer the owner never mentions. Pure.
 */
export const words = (html: string, own = true) =>
  html
    .replace(/<(script|style|svg)\b[\s\S]*?(?:<\/\1>|$)/gi, ' ')
    .replace(/!\[[^[\]]*\]\([^()]*\)/g, ' ')
    .replace(/<[^<>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(nbsp|#160);/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !(own && NEVER_NAME.test(l)))
    .join('\n');

/**
 * The sentences inside a site's script, for a portfolio drawn by JavaScript (its HTML is an empty page). Pure.
 * ponytail: text split over several strings is missed; render the page if a portfolio needs it.
 */
export function proseIn(js: string, own = true): string {
  const out = new Set<string>();
  for (const [, , text] of js.matchAll(/(["`])((?:(?!\1)[^\\\n]){30,600})\1/g)) {
    const all = text.trim().split(/\s+/);
    const plain = all.filter((w) =>
      /^["'(]?[A-Za-z][A-Za-z']*(?:[.,:;)"?][.,:;)"'?]*)?$|^[\d.,]+[%+kKmMsx]?[.,]?$/.test(w),
    );
    if (all.length >= 6 && plain.length / all.length > 0.8 && !/[{}<>=[\]|]|https?:|React|minified/.test(text))
      if (!own || !NEVER_NAME.test(text)) out.add(text.trim());
  }
  return [...out].join('\n');
}

async function portfolioText(address: string, own: boolean): Promise<string> {
  const { url, text: html } = await read(address);
  const text = words(html, own);
  if (text.length > 1500) return text.slice(0, MAX_TEXT);
  const scripts = [...html.matchAll(/<script\b[^<>]+src="([^"]+)"/gi)]
    .map((m) => new URL(m[1], url).href)
    .filter((s) => new URL(s).host === new URL(url).host)
    .slice(0, 3);
  const prose = await Promise.all(
    scripts.map((s) =>
      read(s).then(
        (js) => proseIn(js.text, own),
        () => '',
      ),
    ),
  );
  return [text, ...prose].join('\n').slice(0, MAX_TEXT);
}

async function githubText(user: string, own: boolean): Promise<string> {
  const json = (path: string) =>
    read('https://api.github.com/users/' + path).then(({ text }) => (text ? JSON.parse(text) : null));
  const [me, repos, readme] = await Promise.all([
    json(user).catch(() => null),
    json(`${user}/repos?per_page=100&sort=pushed`).catch(() => null),
    read(`https://raw.githubusercontent.com/${user}/${user}/HEAD/README.md`).then(
      (page) => page.text,
      () => '',
    ),
  ]);
  const list = ((repos || []) as GithubRepo[])
    .filter((r) => !r.fork && r.description)
    .map((r) => `${r.name}: ${r.description}${r.language ? ` (${r.language})` : ''} ${r.html_url}`);
  return words([me?.bio, me?.location, ...list, readme].filter(Boolean).join('\n'), own).slice(0, MAX_TEXT);
}

const cache = new Map<string, { at: number; text: Promise<string> }>();
const kept = (key: string, get: () => Promise<string>): Promise<string> => {
  const had = cache.get(key);
  if (had && Date.now() - had.at < DAY) return had.text;
  const text = get().catch(() => '');
  cache.set(key, { at: Date.now(), text });
  // Nothing came back (the site was down): try again on the next form.
  void text.then((t) => !t && cache.delete(key));
  return text;
};

/** What your portfolio and GitHub say about you, kept for a day. '' when neither can be read. */
export async function ownSources(links: { portfolio: string; github: string }, own = true): Promise<string> {
  const user = githubUser(links.github);
  const key = own ? '' : 'any:';
  const parts = await Promise.all([
    links.portfolio ? kept(key + links.portfolio, () => portfolioText(links.portfolio, own)) : '',
    user ? kept(`${key}github:${user}`, () => githubText(user, own)) : '',
  ]);
  return [
    parts[0] && `PORTFOLIO (${links.portfolio})\n${parts[0]}`,
    parts[1] && `GITHUB (${links.github})\n${parts[1]}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const plain = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^a-z0-9+#@./]+/g, ' ')
    .replace(/[./]+(?= |$)/g, '')
    .trim()} `;

/**
 * Short facts the AI found for this form that your own sources state word for word: kept as learned answers, so the next
 * form has them at once. Never a yes or no, pay, a date, a consent, or anything about one job. Pure.
 */
export function foundFacts(
  fields: FilledField[],
  sources: string,
  learned: Record<string, string> = {},
  company = '',
): Record<string, string> {
  const said = plain(sources);
  const out: Record<string, string> = {};
  for (const f of fields) {
    const value = typeof f.value === 'string' ? f.value.trim() : '';
    const key = learnKey(f.label);
    if (f.by !== 'ai' || f.options?.length || value.length < 4 || value.length > 80 || learned[key] || !key) continue;
    if (
      key.length > 120 ||
      YES_NO_QUESTION.test(key) ||
      /\b(this|our|your) (role|job|position|company|team|office)\b/.test(key)
    )
      continue;
    if (company && key.includes(learnKey(company))) continue;
    if ([JOB_SPECIFIC, FOLLOW_UP, PERSONAL, START_QUESTION, YOUR_CALL].some((re) => re.test(f.label))) continue;
    if (/\b(location|city|country|address|date|how many|years?)\b/.test(key) || isPayQ(f.label) || aiTrap(f.label))
      continue;
    if (said.includes(plain(value))) out[key] = value;
  }
  return out;
}
