// One application, one card in C2 · OPS, whoever told RADAR of it: the match it was sent from, a mail, a line in the
// outreach log. Rows are never deleted or copied: they are joined as they are read.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MatchedJob } from '@/components/dashboard/types';
import { every } from '@/lib/discovery/reads';
import { APPLIES, jobUrlKey, NOT_DONE, STATUSES, type Entry } from '@/lib/outreach/entry';
import { isSchemaMissing } from '@/lib/supabase/errors';
import type { Stage } from '@/types';
import { firm, loose, role, sameFirm } from './applied';
import { MAIL_ONLY } from './lane';
import type { Source } from './origin';

/** Say that `source` knows of these applications: the first one stays the source, a later one joins the others. */
export async function noteSource(supabase: SupabaseClient, userId: string, ids: string[], source: Source) {
  const { data, error } = await supabase
    .from('match_scores')
    .select('id, source, other_sources')
    .eq('user_id', userId)
    .in('id', ids);
  // Before migration 053 there is nowhere to note it.
  if (error && !isSchemaMissing(error)) console.error('[OPS] source not noted:', error.message);
  for (const m of data || []) {
    const others: Source[] = m.other_sources ?? [];
    if (m.source === source || others.includes(source)) continue;
    const { error: e } = await supabase
      .from('match_scores')
      .update(m.source ? { other_sources: [...others, source] } : { source })
      .eq('user_id', userId)
      .eq('id', m.id);
    if (e) console.error('[OPS] source not noted:', e.message);
  }
}

type Known = { source: Source | null; other_sources: Source[] };
/** The sources of each application, or null when they cannot be read (before migration 053). */
export async function loadSources(supabase: SupabaseClient, userId: string): Promise<Map<string, Known> | null> {
  const { data, error } = await every(supabase, userId, 'id, source, other_sources', 'applied');
  if (error && !isSchemaMissing(error)) console.error('[OPS] sources not read:', error.message);
  return error
    ? null
    : new Map((data || []).map((m) => [m.id, { source: m.source ?? null, other_sources: m.other_sources ?? [] }]));
}

export type LoggedApply = Pick<
  Entry,
  | 'id'
  | 'kind'
  | 'status'
  | 'company'
  | 'company_careers_url'
  | 'job_title'
  | 'job_url'
  | 'sent_at'
  | 'last_reply_at'
  | 'notes'
  | 'created_at'
>;
/** The applications in the outreach log, plans left out; none before migration 052. */
export async function loadOutreach(supabase: SupabaseClient, userId: string): Promise<LoggedApply[]> {
  const { data, error } = await supabase
    .from('outreach_log')
    .select(
      'id, kind, status, company, company_careers_url, job_title, job_url, sent_at, last_reply_at, notes, created_at',
    )
    .eq('user_id', userId)
    .in('kind', [...APPLIES])
    .in(
      'status',
      STATUSES.filter((s) => !NOT_DONE.includes(s)),
    )
    .order('created_at', { ascending: false })
    .limit(1000); // ponytail: the newest 1,000 (PostgREST's cap); read in pages if the log ever holds more
  if (error && !isSchemaMissing(error)) console.error('[OPS] outreach not read:', error.message);
  return (data || []) as LoggedApply[];
}

const STAGE: Partial<Record<Entry['status'], Stage>> = {
  replied: 'screening',
  interview: 'interview',
  rejected: 'rejected',
  closed: 'withdrawn',
};
/** An application only the outreach log knows, as a card of C2 · OPS. */
function cardOf(e: LoggedApply): MatchedJob {
  const at = e.sent_at ?? e.created_at;
  const stage = STAGE[e.status] ?? 'applied';
  return {
    ...{ id: 'outreach:' + e.id, score: 0, reasoning: '', matching_skills: [], missing_skills: [] },
    ...{ section: 'recommended', status: 'applied', auto_saved: false, status_changed_at: at, first_seen_at: at },
    ...{ stage, stage_changed_at: stage === 'applied' ? at : (e.last_reply_at ?? at), applied_at: at, notes: e.notes },
    ...{ source: 'manual', other_sources: [], apply_kind: e.kind, resume_version_id: null, last_event: null },
    events: [],
    job: {
      ...{ id: e.id, title: e.job_title ?? '', location: '', work_type: null, skills: [], department: null },
      ...{ apply_url: e.job_url ?? e.company_careers_url ?? '', form_url: '', resolved_url: null, posted_at: null },
      ...{ is_active: true, experience_required: null },
      ...{ salary_min: null, salary_max: null, salary_currency: null },
      company: { name: e.company ?? 'Unknown company', source: null, category: 'Board', provider: 'custom' },
    },
  };
}

const DAY = 86_400_000;
/** The same role at the same company, this far apart at most, is one application found twice. */
const WINDOW = 30 * DAY;
/** A mail (or a line in the log) that names no role is about what you sent there around that day. */
const UNNAMED_WINDOW = 3 * DAY;
const isLog = (m: MatchedJob) => m.id.startsWith('outreach:');
const isMail = (m: MatchedJob) => MAIL_ONLY.test(m.job.apply_url);

/** What two applications are compared by. `also`: the other names of an employer (otherNames). */
function read(m: MatchedJob, also: (company: string) => string[], jobUrl: string | null) {
  const { title, company, resolved_url } = m.job;
  // Every role a Hacker News post names carries the post's one link; a bare site is no posting either.
  const links = isMail(m) || company.provider === 'hackernews' ? [resolved_url] : [resolved_url, jobUrl];
  return {
    keys: links.map(jobUrlKey).filter((k): k is string => !!k && k.includes('/')),
    firms: company.name === 'Unknown company' ? [] : [company.name, ...also(company.name)].map(firm),
    role: role(title),
    named: !!title && title !== 'Application',
    /** Its title is what a mail or a person wrote, often shorter than the posting's. */
    loose: isMail(m) || isLog(m),
    at: Date.parse(m.applied_at || ''),
  };
}
type Facts = ReturnType<typeof read>;
function sameJob(a: Facts, b: Facts): boolean {
  if (a.keys.some((k) => b.keys.includes(k))) return true;
  // Two links on one site are two postings (one title in two cities).
  if (a.keys.some((k) => b.keys.some((j) => j.split('/')[0] === k.split('/')[0]))) return false;
  if (!a.firms.length || !b.firms.some((f) => sameFirm(a.firms[0], f))) return false;
  const apart = Math.abs(a.at - b.at);
  if (!a.named || !b.named) return apart <= UNNAMED_WINDOW;
  return apart <= WINDOW && (a.loose || b.loose ? loose(a.role, b.role) : a.role.title === b.role.title);
}

/** When a source knew of it. A receipt follows what it confirms, and a day without a time is over at its end. */
const knownAt = (m: MatchedJob) =>
  Date.parse(m.applied_at || '') + (m.source === 'gmail' || /T00:00:00/.test(m.applied_at || '') ? DAY : 0);

/** Several rows of one application as one card: the first row's job, the first source, the latest news. */
function join(rows: MatchedJob[]): MatchedJob {
  const [card] = rows;
  if (rows.length === 1) return card;
  const order = [...rows].sort((a, b) => knownAt(a) - knownAt(b));
  const [source = null, ...other_sources] = new Set(
    [...order.map((m) => m.source), ...order.flatMap((m) => m.other_sources ?? [])].filter((s) => !!s) as Source[],
  );
  // A row still at "applied" since the day it was made has no news.
  const news = rows
    .filter((m) => m.stage !== 'applied' || Date.parse(m.stage_changed_at || '') > Date.parse(m.applied_at || ''))
    .sort((a, b) => (Date.parse(b.stage_changed_at || '') || 0) - (Date.parse(a.stage_changed_at || '') || 0))[0];
  const events = rows
    .flatMap((m) => m.events ?? [])
    .sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at))
    .slice(0, 5);
  return {
    ...card,
    ...{ source, other_sources, events, last_event: events[0] ?? null },
    applied_at: order[0].applied_at,
    ...(news ? { stage: news.stage, stage_changed_at: news.stage_changed_at } : {}),
    notes: rows.find((m) => m.notes)?.notes ?? null,
    apply_kind: rows.find((m) => m.apply_kind)?.apply_kind,
    job: { ...card.job, title: rows.map((m) => m.job.title).find((t) => t && t !== 'Application') ?? card.job.title },
  };
}

/**
 * Your applications and the log's, one card per job. Two rows of ONE source stay two: you sent both (one title in two
 * cities). Pure.
 */
export function mergeOps(
  applied: MatchedJob[],
  log: LoggedApply[],
  also: (company: string) => string[] = () => [],
): MatchedJob[] {
  // Postings first, then mails, then the log: the card shown is the one that knows its job best.
  const rows = [
    ...applied.filter((m) => !isMail(m)).map((m) => ({ m, facts: read(m, also, m.job.apply_url) })),
    ...applied.filter(isMail).map((m) => ({ m, facts: read(m, also, null) })),
    ...log.map((e) => ({ m: cardOf(e), facts: read(cardOf(e), also, e.job_url) })),
  ];
  const cards: (typeof rows)[] = [];
  for (const row of rows) {
    let best: typeof rows | null = null;
    let gap = Infinity;
    for (const card of cards) {
      if (!isLog(row.m) && card.some((x) => (x.m.source ?? null) === (row.m.source ?? null))) continue;
      for (const x of card) {
        // The same link beats the same name; between names, the nearest date.
        const far = row.facts.keys.some((k) => x.facts.keys.includes(k)) ? -1 : Math.abs(row.facts.at - x.facts.at);
        if (sameJob(row.facts, x.facts) && !(far >= gap)) [best, gap] = [card, far];
      }
    }
    if (best) best.push(row);
    else cards.push([row]);
  }
  return cards.map((card) => join(card.map((x) => x.m)));
}
