// Your own public pages, read before a form question is left to you: your GitHub profile (bio, repos, profile README)
// and your portfolio. LinkedIn is not read: it allows no automated visits, and shows a sign-in page to anyone else.

import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { githubUser, type GithubRepo } from '@/lib/integrations/github';
import { JOB_SPECIFIC, learnKey } from '@/lib/validate';
import { aiTrap, FOLLOW_UP, isPayQ, NEVER_NAME, PERSONAL, START_QUESTION, YES_NO_QUESTION, YOUR_CALL } from './answers';
import type { FilledField } from './answers';

const DAY = 86_400_000;
const MAX_TEXT = 6000;
const MAX_BYTES = 2_000_000;

// The portfolio address is typed by a user and fetched by the server: never one inside the server's own network.
const inside = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const)
  inside.addSubnet(net, bits, 'ipv4');
// IPv6: unspecified, loopback, unique local, link-local, multicast, and IPv4-mapped (checked as the IPv4 it maps).
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  inside.addSubnet(net, bits, 'ipv6');

const internal = ({ address, family }: { address: string; family: number }) => {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return inside.check(mapped[1], 'ipv4');
  return family === 6 ? inside.check(address, 'ipv6') : inside.check(address, 'ipv4');
};

/** A public https address: every address its name resolves to (IPv4 and IPv6) is outside the server's network. */
export async function isPublic(url: string, resolve: typeof lookup = lookup): Promise<boolean> {
  const { protocol, hostname, port } = new URL(url);
  if (protocol !== 'https:' || port || isIP(hostname.replace(/^\[|\]$/g, ''))) return false;
  const found = await resolve(hostname, { all: true }).catch(() => []);
  return found.length > 0 && !found.some(internal);
}

async function read(url: string): Promise<string> {
  // ponytail: the name is resolved again by fetch; pin the address if this server ever holds more than public data.
  if (!(await isPublic(url))) return '';
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; form-helper)' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok || Number(res.headers.get('content-length') || 0) > MAX_BYTES) return '';
  return (await res.text()).slice(0, MAX_BYTES);
}

/** The words of a page, or of a README: no tags, scripts or badges. Pure. */
export const words = (html: string) =>
  html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&(nbsp|#160);/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !NEVER_NAME.test(l))
    .join('\n');

/**
 * The sentences inside a site's script, for a portfolio drawn by JavaScript (its HTML is an empty page). Pure.
 * ponytail: text split over several strings is missed; render the page if a portfolio needs it.
 */
export function proseIn(js: string): string {
  const out = new Set<string>();
  for (const [, , text] of js.matchAll(/(["`])((?:(?!\1)[^\\\n]){30,600})\1/g)) {
    const all = text.trim().split(/\s+/);
    const plain = all.filter((w) => /^["'(]?[A-Za-z][A-Za-z']*[.,:;)"'?]*$|^[\d.,]+[%+kKmMsx]?[.,]?$/.test(w));
    if (all.length >= 6 && plain.length / all.length > 0.8 && !/[{}<>=[\]|]|https?:|React|minified/.test(text))
      if (!NEVER_NAME.test(text)) out.add(text.trim());
  }
  return [...out].join('\n');
}

async function portfolioText(url: string): Promise<string> {
  const html = await read(url);
  const text = words(html);
  if (text.length > 1500) return text.slice(0, MAX_TEXT);
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/gi)]
    .map((m) => new URL(m[1], url).href)
    .filter((s) => new URL(s).host === new URL(url).host)
    .slice(0, 3);
  const prose = await Promise.all(scripts.map((s) => read(s).then(proseIn, () => '')));
  return [text, ...prose].join('\n').slice(0, MAX_TEXT);
}

async function githubText(user: string): Promise<string> {
  const json = (path: string) => read('https://api.github.com/users/' + path).then((t) => (t ? JSON.parse(t) : null));
  const [me, repos, readme] = await Promise.all([
    json(user).catch(() => null),
    json(`${user}/repos?per_page=100&sort=pushed`).catch(() => null),
    read(`https://raw.githubusercontent.com/${user}/${user}/HEAD/README.md`).catch(() => ''),
  ]);
  const list = ((repos || []) as GithubRepo[])
    .filter((r) => !r.fork && r.description)
    .map((r) => `${r.name}: ${r.description}${r.language ? ` (${r.language})` : ''} ${r.html_url}`);
  return words([me?.bio, me?.location, ...list, readme].filter(Boolean).join('\n')).slice(0, MAX_TEXT);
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
export async function ownSources(links: { portfolio: string; github: string }): Promise<string> {
  const user = githubUser(links.github);
  const parts = await Promise.all([
    links.portfolio ? kept(links.portfolio, () => portfolioText(links.portfolio)) : '',
    user ? kept('github:' + user, () => githubText(user)) : '',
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
