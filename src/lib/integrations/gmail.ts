// ============================
// RADAR — Gmail link: recruiter replies → C2 · OPS
// ============================
// Read-only Google OAuth (gmail.readonly). Every cycle RADAR reads recent application mail, classifies it (offer,
// rejection, assessment, interview, received) and applies it to C2 · OPS:
//   · mail about one of your applications moves its stage (a rejection files it);
//   · mail about an application RADAR never saw (you applied on your own) becomes one, so C2 · OPS stays complete.
// Only the subject, the sender's name and the verdict are stored; bodies are read in memory and dropped.
// Job-alert emails (Indeed, LinkedIn, Welcome to the Jungle) are read as job sources: src/lib/scraper/alert-email.ts.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { SITE_URL } from '@/lib/site';
import { companyKey, htmlToText } from '@/lib/scraper/utils';
import { findsCompanyId } from '@/lib/apply/adopt';
import { noteSource } from '@/lib/apply/merge';
import { every } from '@/lib/discovery/reads';
import { jobUrlKey } from '@/lib/outreach/entry';
import { appliedTo, COMMON_FIRST, MAIL_JOB_URL, roleCore, words } from '@/lib/apply/applied';
import type { Stage } from '@/types';
import { draftForInterview } from './mail-drafts';
import { flagFor } from '@/lib/user-flags';

const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly', 'openid', 'email'];
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** Holds the OAuth state between /api/gmail/connect and /api/gmail/callback. */
export const GMAIL_STATE_COOKIE = 'radar_gmail_state';
const STATE_TTL_MS = 10 * 60_000;

/**
 * The OAuth state: the Clerk user, an expiry and a nonce, signed with the Gmail token key. The callback can trust the
 * user in it when Clerk loses the session on the way back from Google (dev instance on the real domain).
 */
export function signState(tokenKey: string, userId: string, now = Date.now()): string {
  const body = Buffer.from(
    JSON.stringify({ u: userId, e: now + STATE_TTL_MS, n: randomBytes(12).toString('base64url') }),
  ).toString('base64url');
  return body + '.' + createHmac('sha256', tokenKey).update(body).digest('base64url');
}

/** The user a state was signed for, or null when it is tampered with, malformed or expired. */
export function verifyState(tokenKey: string, state: string, now = Date.now()): string | null {
  const [body, sig, extra] = state.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = createHmac('sha256', tokenKey).update(body).digest();
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { u, e } = JSON.parse(Buffer.from(body, 'base64url').toString());
    return typeof u === 'string' && u && typeof e === 'number' && e > now ? u : null;
  } catch {
    return null;
  }
}

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  tokenKey: string;
  redirectUri: string;
}

/** Null until GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GMAIL_TOKEN_KEY are all set. */
export function gmailConfig(): GmailConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const tokenKey = process.env.GMAIL_TOKEN_KEY?.trim();
  if (!clientId || !clientSecret || !tokenKey) return null;
  return { clientId, clientSecret, tokenKey, redirectUri: SITE_URL + '/api/gmail/callback' };
}

/**
 * Asked for only by the explicit CONNECT DRAFTS button (flag mail_drafts): write a Gmail draft (never send) and add a
 * tentative event to your calendar. Google shows them on the consent screen only after the owner adds them to the
 * OAuth client (server steps).
 */
export const WRITE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.events',
];

export function authUrl(cfg: GmailConfig, state: string, write = false): string {
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: [...SCOPES, ...(write ? WRITE_SCOPES : [])].join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + params;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    /** Seconds until Google ends the link itself; absent on a link that lasts. */
    refresh_token_expires_in?: number;
    /** The scopes this grant holds, space separated. */
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw Object.assign(new Error(data.error_description || data.error || 'Google token request failed'), {
      code: data.error,
    });
  }
  return data;
}

export const exchangeCode = (cfg: GmailConfig, code: string) =>
  tokenRequest({
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code',
  });

/**
 * What Settings, the scan and every alert source say about a link only a new consent can fix. Stored as its last_error
 * when Google refuses the token: then nothing reads that inbox by itself until you reconnect.
 */
export const GMAIL_RECONNECT = 'Gmail needs to be reconnected. Press RECONNECT.';

/** Google ended the access, or the stored token was sealed with another GMAIL_TOKEN_KEY. */
export class GmailReconnectError extends Error {
  /** `stored`: Google refused the token itself, so every server may skip the link until you reconnect. */
  constructor(readonly stored = false) {
    super(GMAIL_RECONNECT);
  }
}

/** Sealed tokens the log already says do not open: once per server start, not on every cycle and page view. */
const reported = new Set<string>();

/**
 * Whether only a reconnect can help: Google refused this link's token, or this server's key does not open it. The key
 * is tried each time and the answer never stored: a local server with another key, on the same database, must not
 * switch off the inbox production reads.
 */
export function needsReconnect(
  cfg: GmailConfig,
  link: { user_id: string; refresh_token_enc: string; last_error: string | null },
): boolean {
  if (link.last_error === GMAIL_RECONNECT) return true;
  try {
    decryptSecret(link.refresh_token_enc, cfg.tokenKey);
    return false;
  } catch (err) {
    if (!reported.has(link.refresh_token_enc))
      console.error('[GMAIL]', link.user_id, 'token does not open with this GMAIL_TOKEN_KEY:', (err as Error).message);
    reported.add(link.refresh_token_enc);
    return true;
  }
}

// Expired, revoked or replaced: dead for every server. A token given to another Google client (a new GOOGLE_CLIENT_ID)
// is dead only for this server, so that answer is not stored.
const DEAD_TOKEN = ['invalid_grant', 'unauthorized_client'];

// One access token per link while it is valid: a cycle reads replies and every alert source with it. Kept by the sealed
// refresh token, so a new link (another inbox, perhaps) never reads with the old one's.
const accessTokens = new Map<string, { token: string; until: number }>();

async function accessTokenFor(cfg: GmailConfig, userId: string, refreshTokenEnc: string): Promise<string> {
  const cached = accessTokens.get(refreshTokenEnc);
  if (cached && cached.until > Date.now()) return cached.token;
  const data = await tokenRequest({
    refresh_token: decryptSecret(refreshTokenEnc, cfg.tokenKey),
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
  }).catch((err: Error & { code?: string }) => {
    console.error('[GMAIL]', userId, 'access token refused:', err.code ?? err.name, err.message);
    throw DEAD_TOKEN.includes(err.code ?? '') ? new GmailReconnectError(err.code === 'invalid_grant') : err;
  });
  const token = data.access_token!;
  accessTokens.set(refreshTokenEnc, {
    token,
    until: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000,
  });
  return token;
}

/**
 * A working access token for a linked inbox. Throws GmailReconnectError for a link that needs a reconnect, and marks
 * one Google has just refused, so nothing asks Google again before you reconnect.
 */
export async function openInbox(
  supabase: SupabaseClient,
  cfg: GmailConfig,
  link: { user_id: string; refresh_token_enc: string; connected_at: string; last_error: string | null },
): Promise<string> {
  if (needsReconnect(cfg, link)) throw new GmailReconnectError();
  try {
    return await accessTokenFor(cfg, link.user_id, link.refresh_token_enc);
  } catch (err) {
    if (err instanceof GmailReconnectError && err.stored)
      await supabase
        .from('gmail_links')
        .update({ last_error: GMAIL_RECONNECT })
        .eq('user_id', link.user_id)
        .eq('connected_at', link.connected_at); // not a link you made while this ran
    throw err;
  }
}

// ---- Gmail API ----

export interface MessagePart {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: MessagePart[];
}

export interface GmailMessage {
  id: string;
  threadId?: string;
  internalDate?: string;
  snippet?: string;
  payload?: MessagePart;
}

async function gmailGet<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(GMAIL + path, {
    headers: { authorization: 'Bearer ' + accessToken },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    // Google ended this token early (access revoked): the next read asks for a new one and learns why.
    if (res.status === 401)
      for (const [link, t] of accessTokens) if (t.token === accessToken) accessTokens.delete(link);
    throw new Error('Gmail API ' + res.status + ' on ' + path.split('?')[0]);
  }
  return (await res.json()) as T;
}

export const gmailProfile = (accessToken: string) => gmailGet<{ emailAddress: string }>('/profile', accessToken);

/** Ids of the messages a Gmail search finds, newest first. */
export async function searchMessages(accessToken: string, query: string, max = 50): Promise<string[]> {
  const list = await gmailGet<{ messages?: { id: string }[] }>(
    `/messages?maxResults=${max}&q=` + encodeURIComponent(query),
    accessToken,
  );
  return (list.messages || []).map((m) => m.id);
}

export const getMessage = (accessToken: string, id: string) =>
  gmailGet<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`, accessToken);

export const messageHeader = (msg: GmailMessage, name: string) =>
  msg.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || '';

export const messageDate = (msg: GmailMessage) =>
  msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : new Date().toISOString();

// A job alert is about 100 KB, where Gmail itself stops showing a message. No mail gets to keep the readers busy.
const MAX_BODY = 400_000;
const decodePart = (data?: string) => (data ? Buffer.from(data, 'base64url').toString('utf-8').slice(0, MAX_BODY) : '');

/** The HTML and plain-text bodies of a message; either may be empty. Pure. */
export function messageBodies(part: MessagePart | undefined): { html: string; text: string } {
  const out = { html: '', text: '' };
  const walk = (p: MessagePart | undefined) => {
    if (!p) return;
    if (p.mimeType === 'text/html' && !out.html) out.html = decodePart(p.body?.data);
    else if (p.mimeType === 'text/plain' && !out.text) out.text = decodePart(p.body?.data);
    p.parts?.forEach(walk);
  };
  walk(part);
  // A single-part message without a mime type on the part still carries its body.
  if (!out.html && !out.text && part?.body?.data) {
    const body = decodePart(part.body.data);
    if (/<(html|body|div|table|p|a)\b/i.test(body)) out.html = body;
    else out.text = body;
  }
  return out;
}

export const sealToken = (cfg: GmailConfig, refreshToken: string) => encryptSecret(refreshToken, cfg.tokenKey);

export async function revokeToken(token: string) {
  await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(token), {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

/** Revoke RADAR's access at Google (best effort), then forget the link. */
export async function disconnectGmail(supabase: SupabaseClient, userId: string) {
  const cfg = gmailConfig();
  const { data } = await supabase.from('gmail_links').select('refresh_token_enc').eq('user_id', userId).maybeSingle();
  if (data && cfg) {
    try {
      await revokeToken(decryptSecret(data.refresh_token_enc, cfg.tokenKey));
    } catch {
      // A token sealed with an old key cannot be revoked from here; deleting the row still unlinks it.
    }
  }
  if (data) accessTokens.delete(data.refresh_token_enc);
  const { error } = await supabase.from('gmail_links').delete().eq('user_id', userId);
  if (error) throw new Error(error.message);
}

// ---- Classification (pure) ----

export type MailKind = 'offer' | 'rejection' | 'expired' | 'interview' | 'assessment' | 'received';

// Checked in order: a rejection often mentions "interview", and an offer beats everything.
const RULES: [MailKind, RegExp][] = [
  ['offer', /\b(offer letter|pleased to offer|extend(ing)? (you )?an offer|job offer)\b/i],
  [
    'rejection',
    // A negation is required, so "excited to move forward with your application" is not read as a rejection.
    /(regret to inform|(will not|won['’]t|not) (be )?(to )?(moving|move|proceeding|proceed) (forward|ahead|with your (application|candidacy))|decided (not )?to (pursue|proceed with|move forward with) other|other candidates|no longer (under consideration|considering)|not (been )?selected|position has (been )?(filled|closed)|will not be progressing)/i,
  ],
  [
    'expired',
    /\b((link|invitation|invite|assessment|test|challenge|deadline) (has |have )?(now )?(expired|passed|closed)|(has|have) expired|missed the deadline|no longer (able to (complete|submit)|accepting submissions))\b/i,
  ],
  [
    'assessment',
    /\b(assessment|coding (challenge|test|exercise)|take[- ]home|hackerrank|codility|codesignal|online test|technical (test|assignment))\b/i,
  ],
  [
    'interview',
    /\b(interview|phone screen|schedule (a )?(call|chat|time|meeting)|your availability|next (round|step)s?|speak with you|meet with you)\b/i,
  ],
  [
    'received',
    /(thank(s| you) for (applying|your application|your interest)|application (has been |was )?(received|submitted|sent|successful)|we (have )?received your application|you('ve| have) applied (to|for))/i,
  ],
];

/**
 * What a recruiter email says. The verdict usually sits in the subject or first lines (the snippet), but a rejection
 * often comes after a paragraph of thanks, so rejection phrases are also looked for in the body. A bare
 * "unfortunately" counts only up top: confirmations say "unfortunately we can't reply to everyone" further down.
 */
// An invitation, not a mention: "we'll be in touch if there are next steps" and "ace your interview with our app"
// (a confirmation's marketing) are not interviews.
const INVITED =
  /\b(schedul\w* (an? |your )?(interview|call|chat|time)|invit\w* (you )?(to|for) (an? |the )?(interview|call|chat)|interview (invitation|invite|request|scheduled|confirmation)|your availability|book a (time|slot)|calendly\.com|phone screen)\b/i;

// A condition, not a verdict: Clara's receipt said "If you're not selected for this position, keep an eye on our jobs
// page", and RADAR filed it as a rejection (2026-11-28). The clause runs to the next comma or sentence end.
const CONDITIONAL = /\b(if|should|in case|in the event|unless|whether)\b[^.!?,;]*/gi;

export function classifyEmail(subject: string, snippet: string, body = ''): MailKind | null {
  const head = subject + '\n' + snippet;
  const rule = (kind: MailKind) => RULES.find(([k]) => k === kind)![1];
  if (rule('offer').test(head)) return 'offer';
  const verdicts = (head + '\n' + body).replace(CONDITIONAL, ' ');
  if (rule('rejection').test(verdicts) || /\bunfortunately\b/i.test(head)) return 'rejection';
  if (rule('expired').test(head)) return 'expired';
  // A confirmation stays a confirmation unless it really invites you to talk.
  if (rule('received').test(head) && !INVITED.test(head)) return 'received';
  if (rule('assessment').test(head)) return 'assessment';
  if (rule('interview').test(head))
    return INVITED.test(head + '\n' + body) || /\binterview\b/i.test(subject) ? 'interview' : null;
  return rule('received').test(head) ? 'received' : null;
}

// Mail sent by an applicant-tracking system, or that speaks of an application, can open one in C2 · OPS. A newsletter
// that says "thank you for your interest", or offers a "free skills assessment", cannot.
const ATS_MAIL =
  /@([a-z0-9-]+\.)*(greenhouse(-mail)?\.io|lever\.co|hire\.lever\.co|ashbyhq\.com|myworkday(jobs)?\.com|workday\.com|smartrecruiters\.com|workablemail\.com|workable\.com|icims\.com|jobvite\.com|teamtailor(-mail)?\.com|recruitee\.com|bamboohr\.com|breezy(mail)?\.(hr|com)|personio\.(de|com)|rippling\.com|dover\.com|gem\.com|successfactors\.(com|eu)|taleo\.net|oraclecloud\.com|linkedin\.com|indeed\.com|indeedemail\.com|wellfound\.com|naukri\.com|instahyre\.com)>?\s*$/i;
const ABOUT_APPLYING = /\b(appl(y|ying|ied|ication)|candidacy)\b/i;

/** Whether mail can open an application: sent by an ATS, or its subject or first lines speak of applying. */
export const isRecruitingMail = (from: string, text: string) => ATS_MAIL.test(from.trim()) || ABOUT_APPLYING.test(text);

const ROLE_WORDS =
  /\b(recruit(ing|ment|er)?|talent( acquisition)?|careers?|hiring( team)?|team|hr|jobs?|people( ops)?|notifications?|no-?reply|do-?not-?reply|via \w+)\b/gi;
const NOT_A_COMPANY =
  /^(greenhouse|lever|workday|ashby|smartrecruiters|workable|icims|jobvite|teamtailor|recruitee|bamboohr|linkedin|indeed|gmail|google|mail|info|support|the|my)?$/i;
const NAME = `([A-Z0-9][\\w&.'’-]*(?: [A-Z0-9&][\\w&.'’-]*){0,4})`;
const COMPANY_IN_SUBJECT = [
  new RegExp(`\\b(?:appl(?:ying|ied|ication(?: was sent)?)|interest)\\s+(?:to|at|with|in)\\s+${NAME}`),
  new RegExp(`\\byour\\s+${NAME}\\s+application\\b`),
  new RegExp(`\\b(?:interview|offer|assessment)\\s+(?:at|with|from)\\s+${NAME}`),
];

/** The employer an application email is from: named in the subject, the sender's name, or the sender's domain. */
export function employerFromMail(from: string, subject: string): string | null {
  for (const re of COMPANY_IN_SUBJECT) {
    const name = re
      .exec(subject)?.[1]
      ?.replace(/[.!,:;]+$/, '')
      .trim();
    if (name && !NOT_A_COMPANY.test(name)) return name.slice(0, 80);
  }
  // The display name only: a bare "careers@scale.com" has none, and its domain is read below.
  const display = (from.includes('<') ? from.slice(0, from.indexOf('<')) : '')
    .replace(/["']/g, '')
    .replace(ROLE_WORDS, ' ')
    .replace(/[@|·,–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (display && !NOT_A_COMPANY.test(display) && !display.includes('@')) return display.slice(0, 80);
  const domain = /@([a-z0-9.-]+)>?\s*$/i.exec(from)?.[1]?.toLowerCase();
  if (!domain || ATS_MAIL.test('@' + domain)) return null;
  const label = domain.split('.').slice(-2, -1)[0];
  return label && !NOT_A_COMPANY.test(label) ? label[0].toUpperCase() + label.slice(1) : null;
}

const ROLE_PATTERNS = [
  /\b(?:for|to) (?:the|our) (.{3,80}?) (?:position|role|opening|job|vacancy)\b/i,
  /\bapplication for (?:the )?(.{3,80}?)(?: (?:position|role|opening)\b| at\b|[.,!]|$)/im,
  // "Applying for" names a role; "applying to Okta" names the company (122 mail applications got the company as role).
  /\bapplying for (?:the )?(.{3,80}?)(?: (?:position|role)\b| at\b|[.,!]|$)/im,
  /\b(?:position|role) of (.{3,80}?)(?: at\b|[.,!]|$)/im,
];

/** The role an application email names, or null. */
export function roleFromMail(subject: string, body: string): string | null {
  for (const re of ROLE_PATTERNS) {
    const role = re.exec(subject)?.[1] || re.exec(body.slice(0, 3000))?.[1];
    if (role && !/\b(you|your|our|this|that)\b/i.test(role)) return role.replace(/["“”]/g, '').trim();
  }
  return null;
}

export interface Application {
  id: string;
  stage: Stage | null;
  title: string;
  company: string;
  applied_at: string | null;
  /** The links of its posting. */
  urls?: (string | null)[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `small` as whole words inside `big`: "ai engineer" is not inside "kai engineer". */
const within = (small: string, big: string) => (' ' + big + ' ').includes(' ' + small + ' ');
/**
 * One role in two spellings, among applications the mail already names by company: one inside the other, or the same
 * core ("AI Developer (Helsinki)", "AI Developer - LLM"). Looser than appliedTo, which weighs any posting at a company.
 */
const sameRole = (a: string, b: string) => {
  const x = words(a);
  const y = words(b);
  const core = roleCore(a);
  return !!x && !!y && (within(y, x) || within(x, y) || (core.includes(' ') && core === roleCore(b)));
};
/** The company in the mail as a whole word, however it is spelled there ("Tonic.ai", "Tonic AI", "Baseten Labs"). */
const namesCompany = (hay: string, company: string) => {
  const names = [words(company), companyKey(company)].filter((n) => n.length >= 2);
  const key = companyKey(company);
  return (
    names.some((n) => new RegExp('(^| )' + escapeRe(n) + '( |$)').test(hay)) ||
    (key.length >= 4 && hay.split(' ').some((w) => companyKey(w) === key))
  );
};

/**
 * The application an email is about: the company must appear as a whole word in the sender, subject or snippet.
 * Failing that, the company's own first word does ("Clara" for Clara Lending) when the sender's domain or the role
 * backs it up. With several roles at one company, the role the email names wins, else the latest application sent
 * by the mail's date `at` (a receipt never comes before its application). An email that names a role none of them has
 * is about another application (null), so it is not filed under the wrong one.
 */
export function matchApplication(
  text: string,
  apps: Application[],
  role: string | null = null,
  at: string | null = null,
): Application | null {
  const hay = words(text);
  let hits = apps.filter((a) => namesCompany(hay, a.company));
  if (!hits.length) {
    const domain = /@([a-z0-9-]+)\.[a-z.]+/i.exec(text.split('\n')[0])?.[1]?.toLowerCase();
    hits = apps.filter((a) => {
      const first = words(a.company).split(' ')[0] || '';
      if (first.length < 4 || COMMON_FIRST.test(first) || !new RegExp('(^| )' + first + '( |$)').test(hay))
        return false;
      const core = roleCore(a.title);
      return domain === first || (core.includes(' ') && hay.includes(core)) || (!!role && sameRole(a.title, role));
    });
  }
  if (!hits.length) return null;
  const byTitle = hits.find(
    (a) => (words(a.title) && hay.includes(words(a.title))) || (role && sameRole(a.title, role)),
  );
  if (byTitle) return byTitle;
  if (role && hits.every((a) => a.title !== 'Application')) return null;
  const latest = [...hits].sort((a, b) => (b.applied_at || '').localeCompare(a.applied_at || ''));
  const by = at ? Date.parse(at) + 600_000 : Infinity; // ten minutes for clocks and slow ATS writes
  return latest.find((a) => !a.applied_at || Date.parse(a.applied_at) <= by) ?? latest[0];
}

/**
 * The application whose posting an email links to, when it also names that company: a mail lists other jobs too
 * ("similar jobs"), and those are not what it is about.
 */
export function matchByLink(text: string, body: string, apps: Application[]): Application | null {
  const links = body.replace(/&amp;/g, '&').match(/https?:\/\/[^\s"'<>)\]]+/g) ?? [];
  // LinkedIn's mails link a job under /comm/.
  const keys = new Set(links.map((l) => jobUrlKey(l.replace('linkedin.com/comm/', 'linkedin.com/'))));
  const hay = words(text);
  return (
    apps.find(
      (a) =>
        a.urls?.some((u) => u && !u.startsWith(MAIL_JOB_URL) && keys.has(jobUrlKey(u))) && namesCompany(hay, a.company),
    ) ?? null
  );
}

const ORDER: Stage[] = ['applied', 'screening', 'interview', 'offer'];

/** The stage an email implies, or null when it would not move the application forward. */
export function nextStage(kind: MailKind, current: Stage | null): Stage | null {
  const now = current || 'applied';
  if (now === 'rejected' || now === 'withdrawn' || now === 'offer') return null;
  if (kind === 'rejection') return 'rejected';
  // An assessment or invitation whose window closed: out of the running, not rejected.
  if (kind === 'expired') return 'withdrawn';
  const target: Stage | null =
    kind === 'offer' ? 'offer' : kind === 'interview' ? 'interview' : kind === 'assessment' ? 'screening' : null;
  if (!target) return null;
  return ORDER.indexOf(target) > ORDER.indexOf(now) ? target : null;
}

// ---- Sync ----

const QUERY =
  '-from:me -in:sent (subject:application OR subject:applying OR subject:applied OR subject:interview OR subject:candidacy OR subject:offer OR assessment OR "thank you for applying" OR "application was sent" OR unfortunately OR "next steps" OR "other candidates" OR "regret to inform" OR "not to move forward" OR "not be moving forward")';

export interface GmailSyncResult {
  scanned: number;
  matched: number;
  updated: number;
  /** Applications RADAR had not seen (you applied elsewhere), opened in C2 · OPS from your mail. */
  created: number;
  error?: string;
}

const EMPTY: Omit<GmailSyncResult, 'error'> = { scanned: 0, matched: 0, updated: 0, created: 0 };

async function loadApplications(supabase: SupabaseClient, userId: string): Promise<Application[]> {
  const { data, error } = await every(
    supabase,
    userId,
    'id, stage, applied_at, jobs!inner(title, employer, apply_url, resolved_url, companies!inner(name))',
    'applied',
  );
  if (error) throw new Error('Reading applications failed: ' + error.message);
  return (data || []).map((r) => {
    const job = (Array.isArray(r.jobs) ? r.jobs[0] : r.jobs) as {
      title: string;
      employer: string | null;
      apply_url: string;
      resolved_url: string | null;
      companies: { name: string } | { name: string }[];
    };
    const company = Array.isArray(job.companies) ? job.companies[0] : job.companies;
    return {
      id: r.id,
      stage: r.stage,
      title: job.title,
      company: job.employer || company.name,
      applied_at: r.applied_at,
      urls: [job.apply_url, job.resolved_url],
    };
  });
}

/** An application RADAR never saw, opened from your mail: a job of yours plus an applied match for it. */
async function openApplication(
  supabase: SupabaseClient,
  userId: string,
  mail: { company: string; role: string | null; at: string; stage: Stage },
): Promise<Application> {
  const title = mail.role || 'Application';
  // A job RADAR already showed you (Discovery, Vault, ZERO-DAY): that match becomes the application, so the role
  // leaves your lists everywhere instead of a second record appearing beside it.
  // The same rule as the scan's (appliedTo): the exact role first; else the mail's shorter role ("AI-Native Engineer")
  // when only one open posting there carries it, so a vague mail never marks the wrong posting applied.
  if (mail.role) {
    const exact = [{ company: mail.company, title: mail.role }];
    const loose = [{ company: mail.company, title: mail.role, gmail: true }];
    let twin: { id: string } | null = null;
    const near: string[] = [];
    for (let from = 0; !twin; from += 1000) {
      const { data } = await supabase
        .from('match_scores')
        .select('id, jobs!inner(title, employer, is_active, companies!inner(name))')
        .eq('user_id', userId)
        .in('status', ['new', 'saved'])
        .eq('jobs.is_active', true)
        .order('id')
        .range(from, from + 999);
      for (const m of data || []) {
        const j = (Array.isArray(m.jobs) ? m.jobs[0] : m.jobs) as {
          title: string;
          employer: string | null;
          companies: { name: string } | { name: string }[];
        };
        const c = Array.isArray(j.companies) ? j.companies[0] : j.companies;
        const company = j.employer || c?.name || '';
        if (appliedTo(exact, company, j.title)) twin = m;
        else if (appliedTo(loose, company, j.title)) near.push(m.id);
        if (twin) break;
      }
      if (!data || data.length < 1000) break;
    }
    if (!twin && near.length === 1) twin = { id: near[0] };
    if (twin) {
      const { error } = await supabase
        .from('match_scores')
        .update({
          status: 'applied',
          auto_saved: false,
          stage: mail.stage,
          applied_at: mail.at,
          stage_changed_at: mail.at,
          status_changed_at: mail.at,
        })
        .eq('id', twin.id);
      if (error) throw new Error('Saving the application failed: ' + error.message);
      return { id: twin.id, stage: mail.stage, title, company: mail.company, applied_at: mail.at };
    }
  }
  const externalId =
    'mail:' +
    createHash('sha256')
      .update(userId + '|' + mail.company.toLowerCase() + '|' + title.toLowerCase())
      .digest('hex')
      .slice(0, 24);
  const { data: job, error: jobError } = await supabase
    .from('jobs')
    .upsert(
      {
        company_id: await findsCompanyId(supabase),
        external_id: externalId,
        title,
        employer: mail.company,
        apply_url: MAIL_JOB_URL,
        is_active: false,
        scraped_at: mail.at,
      },
      { onConflict: 'company_id,external_id' },
    )
    .select('id')
    .single();
  if (jobError) throw new Error('Saving the application failed: ' + jobError.message);
  const { data: match, error } = await supabase
    .from('match_scores')
    .upsert(
      {
        user_id: userId,
        job_id: job.id,
        score: 0,
        section: 'recommended',
        status: 'applied',
        stage: mail.stage,
        applied_at: mail.at,
        stage_changed_at: mail.at,
        status_changed_at: mail.at,
      },
      { onConflict: 'user_id,job_id' },
    )
    .select('id')
    .single();
  if (error) throw new Error('Saving the application failed: ' + error.message);
  return { id: match.id, stage: mail.stage, title, company: mail.company, applied_at: mail.at };
}

/** Read new application mail for one user and apply what it says to C2 · OPS. Tries a link marked dead too (SYNC NOW). */
export async function syncGmail(supabase: SupabaseClient, userId: string): Promise<GmailSyncResult> {
  const cfg = gmailConfig();
  if (!cfg) return { ...EMPTY, error: 'Gmail is not configured on the server.' };
  const { data: link } = await supabase
    .from('gmail_links')
    .select('refresh_token_enc, connected_at, last_synced_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (!link) return { ...EMPTY, error: 'Gmail is not connected.' };
  // Without its mark, a link Google refused before is tried again. Still refused, it is not counted as read.
  const open = () => openInbox(supabase, cfg, { ...link, user_id: userId, last_error: null });

  const finish = async (result: GmailSyncResult) => {
    await supabase
      .from('gmail_links')
      .update({ last_synced_at: new Date().toISOString(), last_error: result.error || null })
      .eq('user_id', userId)
      .eq('connected_at', link.connected_at); // not a link you made while this ran
    return result;
  };

  let accessToken: string;
  try {
    accessToken = await open();
  } catch (err) {
    if (err instanceof GmailReconnectError) return { ...EMPTY, error: GMAIL_RECONNECT };
    return finish({ ...EMPTY, error: 'Could not refresh Gmail access. RADAR will retry on the next cycle.' });
  }

  // A Gmail or database failure mid-sync is recorded on the link, so Settings can show it.
  try {
    const apps = await loadApplications(supabase, userId);
    const days = link.last_synced_at
      ? Math.min(30, Math.max(1, Math.ceil((Date.now() - Date.parse(link.last_synced_at)) / 86_400_000) + 1))
      : 30;
    const ids = await searchMessages(accessToken, `newer_than:${days}d ${QUERY}`, 50);
    if (!ids.length) return finish({ ...EMPTY });

    const { data: seen } = await supabase
      .from('ops_events')
      .select('external_id')
      .eq('user_id', userId)
      .in('external_id', ids);
    const done = new Set((seen || []).map((e) => e.external_id));

    const result = { ...EMPTY, scanned: ids.length };
    // The write scopes (migration 043), read apart so a database without the column still syncs.
    const { data: grant } = (await flagFor(supabase, userId, 'mail_drafts'))
      ? await supabase.from('gmail_links').select('scopes').eq('user_id', userId).maybeSingle()
      : { data: null };
    // Oldest first, so "received" opens an application before its later rejection moves it.
    for (const id of ids.filter((x) => !done.has(x)).reverse()) {
      const msg = await getMessage(accessToken, id);
      const subject = messageHeader(msg, 'subject');
      const from = messageHeader(msg, 'from');
      const { html, text } = messageBodies(msg.payload);
      const body = (text || htmlToText(html)).slice(0, 6000);
      const kind = classifyEmail(subject, msg.snippet || '', body);
      if (!kind) continue;
      const at = messageDate(msg);
      const role = roleFromMail(subject, body);
      const about = [from, subject, msg.snippet].join('\n');
      let app = matchByLink(about, html + '\n' + text, apps) ?? matchApplication(about, apps, role, at);
      if (!app) {
        const company = isRecruitingMail(from, subject + '\n' + (msg.snippet || ''))
          ? employerFromMail(from, subject)
          : null;
        if (!company) continue;
        app = await openApplication(supabase, userId, {
          company,
          role,
          at,
          stage: kind === 'received' ? 'applied' : (nextStage(kind, 'applied') ?? 'applied'),
        });
        apps.push(app);
        result.created += 1;
      } else {
        result.matched += 1;
        const stage = nextStage(kind, app.stage);
        if (stage) {
          const { error } = await supabase
            .from('match_scores')
            .update({ stage, stage_changed_at: at })
            .eq('user_id', userId)
            .eq('id', app.id);
          if (!error) {
            app.stage = stage;
            result.updated += 1;
          }
        }
      }

      await noteSource(supabase, userId, [app.id], 'gmail');

      const sender = from.replace(/<.*>/, '').replace(/"/g, '').trim() || 'recruiter';
      await supabase.from('ops_events').upsert(
        {
          user_id: userId,
          match_id: app.id,
          source: 'gmail',
          kind,
          summary: `${subject.slice(0, 160)} — ${sender.slice(0, 60)}`,
          external_id: id,
          occurred_at: at,
        },
        { onConflict: 'user_id,external_id', ignoreDuplicates: true },
      );
      if (kind === 'interview' && grant)
        await draftForInterview(
          supabase,
          userId,
          accessToken,
          msg,
          {
            subject,
            body,
            company: app.company ?? null,
            matchId: app.id,
            at,
          },
          grant.scopes,
        );
    }
    return finish(result);
  } catch (err) {
    console.error('[GMAIL]', userId, err instanceof Error ? err.message : err);
    // After a 401 the cached token is gone, so asking for one says whether the link itself is dead.
    const dead = await open().then(
      () => false,
      (e) => e instanceof GmailReconnectError,
    );
    if (dead) return { ...EMPTY, error: GMAIL_RECONNECT };
    return finish({ ...EMPTY, error: 'Reading Gmail failed. RADAR will retry on the next cycle.' });
  }
}

/** What a scan's inbox read did, for SCAN://LIVE. */
export interface InboxRead {
  linked: boolean;
  /** Minutes since the last read when it was recent enough to skip, else null. */
  minutes: number | null;
  /** Mails filed this read (replies to applications, and applications RADAR had not seen). */
  mails: number;
  /** Applications you sent on other sites, found this read. */
  found: number;
  error?: string;
}

/**
 * Gmail read before a scan once its last read is over `maxAgeMs` old, so a role you applied to on another site is
 * known before the scan looks for roles you applied to. The 6-hourly cron reads it too.
 */
export async function syncGmailIfStale(
  supabase: SupabaseClient,
  userId: string,
  maxAgeMs = 3_600_000,
): Promise<InboxRead> {
  const { data: link } = await supabase
    .from('gmail_links')
    .select('user_id, refresh_token_enc, last_synced_at, last_error')
    .eq('user_id', userId)
    .maybeSingle();
  if (!link) return { linked: false, minutes: null, mails: 0, found: 0 };
  const cfg = gmailConfig();
  if (cfg && needsReconnect(cfg, link))
    return { linked: true, minutes: null, mails: 0, found: 0, error: GMAIL_RECONNECT };
  const age = link.last_synced_at ? Date.now() - Date.parse(link.last_synced_at) : Infinity;
  if (age < maxAgeMs) return { linked: true, minutes: Math.round(age / 60_000), mails: 0, found: 0 };
  const r = await syncGmail(supabase, userId);
  return { linked: true, minutes: null, mails: r.matched + r.created, found: r.created, error: r.error };
}

/** Sync every linked user, oldest sync first, until the time budget runs out. Links that need a reconnect wait for it. */
export async function syncAllGmail(supabase: SupabaseClient, deadline: number) {
  const cfg = gmailConfig();
  if (!cfg) return [];
  const { data: links, error } = await supabase
    .from('gmail_links')
    .select('user_id, refresh_token_enc, last_error')
    .order('last_synced_at', { ascending: true, nullsFirst: true });
  if (error) return [];
  const results: (GmailSyncResult & { userId: string })[] = [];
  for (const link of links || []) {
    if (needsReconnect(cfg, link)) continue;
    const { user_id } = link;
    if (Date.now() > deadline - 10_000) break;
    try {
      results.push({ userId: user_id, ...(await syncGmail(supabase, user_id)) });
    } catch (err) {
      console.error('[GMAIL]', user_id, err instanceof Error ? err.message : err);
    }
  }
  return results;
}

/** An assessment invite (CodeSignal, HackerRank) usually expires in a week. */
const ASSESSMENT_WINDOW_MS = 7 * 86_400_000;

/**
 * Applications stuck at screening (an assessment invite) with nothing newer for a week: the window has passed, so
 * they close as missed (withdrawn), with the reason in C2 · OPS. Idempotent: one event per application.
 */
export async function expireStaleAssessments(supabase: SupabaseClient, now = Date.now()): Promise<number> {
  const { data, error } = await supabase
    .from('match_scores')
    .select('id, user_id')
    .eq('status', 'applied')
    .eq('stage', 'screening')
    .lt('stage_changed_at', new Date(now - ASSESSMENT_WINDOW_MS).toISOString());
  if (error) throw new Error('Reading screening applications failed: ' + error.message);
  const at = new Date(now).toISOString();
  for (const m of data || []) {
    await supabase.from('match_scores').update({ stage: 'withdrawn', stage_changed_at: at }).eq('id', m.id);
    await supabase.from('ops_events').upsert(
      {
        user_id: m.user_id,
        match_id: m.id,
        source: 'radar',
        kind: 'expired',
        summary: 'Assessment window passed: no result a week after the invite',
        external_id: 'expired:' + m.id,
        occurred_at: at,
      },
      { onConflict: 'user_id,external_id', ignoreDuplicates: true },
    );
  }
  return (data || []).length;
}
