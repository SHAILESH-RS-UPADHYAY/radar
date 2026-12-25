// The outreach log in the database. Every query here carries the user's id. The unique (user_id, dedupe_key) of
// migration 052 decides what is a second log of the same act: a write goes in first and the refusal is read, so two
// tools that race still leave one row. Database errors are thrown; forOutreachUser answers them.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  companyNameKey,
  defaultStatus,
  emailKey,
  ENTRY_COLUMNS,
  jobUrlKey,
  keysOf,
  NOT_DONE,
  profileKey,
  wentOut,
  type Entry,
  type EntryPatch,
  type Kind,
  type NewEntry,
  type Status,
} from './entry';

const TABLE = 'outreach_log';
const PAGE = 1000; // PostgREST gives at most this many rows per read
type Fields = Omit<Entry, 'id' | 'created_at' | 'updated_at'>;
type Keys = ReturnType<typeof keysOf>;
type Answer = { data: unknown; error: { code?: string; message: string } | null };

const FIELDS = ENTRY_COLUMNS.split(', ').filter(
  (c) => !['id', 'created_at', 'updated_at'].includes(c),
) as (keyof Fields)[];
const planned = (s: Status) => NOT_DONE.includes(s);
/** How far along a status is. A merge only ever goes up. */
const RANK: Record<Status, number> = {
  planned: 0,
  drafted: 1,
  sent: 2,
  applied: 2,
  no_reply: 3,
  replied: 4,
  interview: 5,
  rejected: 6,
  closed: 6,
};
const isEmpty = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length);
/** A day alone is stored as its noon in UTC, which is that same day from America to India. */
const iso = (v: string | null | undefined) => (v ? new Date(v.length === 10 ? v + 'T12:00Z' : v).toISOString() : null);
const must = <T>({ data, error }: Answer): T => {
  if (error) throw error;
  return data as T;
};
// The database writes the same moment its own way ("+00:00"), and a follow-up's key holds its UTC day.
const keysFor = (f: Fields): Keys => keysOf({ ...f, sent_at: iso(f.sent_at) });

/** A new row, every column set. `now` stands in for a missing send time; null leaves it unknown. */
function fieldsOf(e: NewEntry, doneBy: string, now: string | null): Fields {
  const status = e.status ?? defaultStatus(e.kind);
  const given = e as Partial<Fields>;
  return {
    ...(Object.fromEntries(FIELDS.map((c) => [c, given[c] ?? null])) as unknown as Fields),
    status,
    sent_at: iso(e.sent_at) ?? (planned(status) || status === 'closed' ? null : now),
    last_reply_at: iso(e.last_reply_at) ?? (status === 'replied' ? now : null),
    tags: e.tags ?? [],
    done_by: e.done_by || doneBy,
  };
}

/** One act told twice: empty columns are filled, and the status only goes up. A plan that was done takes the act's words. */
function merge<T extends Fields>(old: T, next: Fields): T {
  const up = RANK[next.status] > RANK[old.status];
  const wins = up && planned(old.status);
  const out: T = { ...old, status: up ? next.status : old.status };
  for (const c of FIELDS)
    // A follow-up date that is gone from a done row was cleared by hand: a second import does not bring it back.
    if (
      c !== 'status' &&
      !isEmpty(next[c]) &&
      (wins || isEmpty(old[c])) &&
      (c !== 'followup_due' || planned(old.status))
    )
      Object.assign(out, { [c]: next[c] });
  return keepDone(old, out);
}
/** An act that happened on an unknown day keeps counting when its row is closed: the day it was logged stands in. */
function keepDone<T extends Fields>(old: Fields, next: T): T {
  if (next.status === 'closed' && !next.sent_at && wentOut(old))
    next.sent_at = iso((old as Partial<Entry>).created_at) ?? new Date().toISOString();
  return next;
}

const byKey = async (db: SupabaseClient, userId: string, key: string) =>
  must<Entry | null>(
    await db.from(TABLE).select(ENTRY_COLUMNS).eq('user_id', userId).eq('dedupe_key', key).maybeSingle(),
  );
export const byId = async (db: SupabaseClient, userId: string, id: string) =>
  must<Entry | null>(await db.from(TABLE).select(ENTRY_COLUMNS).eq('user_id', userId).eq('id', id).maybeSingle());

/**
 * Write what differs between two versions of a row. `clash`: another row already is that act. Neither: the row is
 * gone or was changed since it was read, so read it again and decide anew.
 */
async function change(db: SupabaseClient, userId: string, old: Entry, next: Entry) {
  const keys = keysFor(next);
  const diff = Object.fromEntries(
    FIELDS.filter((c) => JSON.stringify(old[c]) !== JSON.stringify(next[c])).map((c) => [c, next[c]]),
  );
  const r: Answer = await db
    .from(TABLE)
    .update({ ...diff, ...keys, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', old.id)
    .eq('updated_at', old.updated_at)
    .select(ENTRY_COLUMNS)
    .maybeSingle();
  if (r.error?.code === '23505') return { clash: await byKey(db, userId, keys.dedupe_key) };
  return { entry: must<Entry | null>(r) };
}

/** How often a write reads the row again when another one came in between. */
const TRIES = 4;
const busy = () => new Error('outreach: the row kept changing while it was written');

/** Log one act, or give back the row that already holds it. A plan (or a draft) for it moves forward instead. */
export async function logEntry(
  db: SupabaseClient,
  userId: string,
  e: NewEntry,
  doneBy: string,
): Promise<{ entry: Entry; created: boolean; updated?: true }> {
  const row = fieldsOf(e, doneBy, new Date().toISOString());
  const keys = keysFor(row);
  const made: Answer = await db
    .from(TABLE)
    .insert({ ...row, ...keys, user_id: userId })
    .select(ENTRY_COLUMNS)
    .single();
  if (made.error?.code !== '23505') return { entry: must<Entry>(made), created: true };
  for (let tries = 0; tries < TRIES; tries++) {
    const old = await byKey(db, userId, keys.dedupe_key);
    if (!old) throw made.error; // deleted in between
    if (!planned(old.status) || RANK[row.status] <= RANK[old.status]) return { entry: old, created: false };
    // Only while it is still that plan: of two tools that do it at once, one gets `updated`.
    const { entry, clash } = await change(db, userId, old, merge(old, row));
    if (entry) return { entry, created: false, updated: true };
    if (clash) return { entry: clash, created: false };
  }
  throw busy();
}

/** null when the row is not this user's; `error` when nothing would say who it was for; `clash` is the row in the way. */
export async function patchEntry(
  db: SupabaseClient,
  userId: string,
  id: string,
  patch: EntryPatch,
): Promise<{ entry?: Entry; clash?: Entry | null; error?: string } | null> {
  for (let tries = 0; tries < TRIES; tries++) {
    const old = await byId(db, userId, id);
    if (!old) return null;
    const done = await patchOnce(db, userId, old, patch);
    if (done) return done;
  }
  throw busy();
}
async function patchOnce(db: SupabaseClient, userId: string, old: Entry, patch: EntryPatch) {
  const now = new Date().toISOString();
  const next = {
    ...old,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
  } as Entry;
  next.done_by ||= old.done_by;
  if (patch.sent_at) next.sent_at = iso(patch.sent_at);
  if (patch.last_reply_at) next.last_reply_at = iso(patch.last_reply_at);
  if (patch.status === 'replied') next.last_reply_at ??= now;
  if (patch.status === 'sent' || patch.status === 'applied') next.sent_at ??= now;
  if (patch.sent_at === undefined) keepDone(old, next);
  // NewEntry's own rule: rows about nobody would all count as the same act.
  if (!(next.person_name || next.person_profile_url || next.person_email || next.company || next.job_url))
    return { error: 'Keep at least one of: a profile link, an email, a job link, a company or a name.' };
  const { entry, clash } = await change(db, userId, old, next);
  if (clash !== undefined) return { clash };
  return entry ? { entry } : null;
}

export async function deleteEntry(db: SupabaseClient, userId: string, id: string): Promise<boolean> {
  return !!must<unknown[] | null>(await db.from(TABLE).delete().eq('user_id', userId).eq('id', id).select('id'))
    ?.length;
}

/** Every row of one user, oldest first, so a row added while this reads lands on the last page. */
async function readAll<T>(db: SupabaseClient, userId: string, columns: string): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const page =
      must<T[] | null>(
        await db
          .from(TABLE)
          .select(columns)
          .eq('user_id', userId)
          .order('created_at')
          .order('id')
          .range(all.length, all.length + PAGE - 1),
      ) ?? [];
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}
export const exportEntries = async (db: SupabaseClient, userId: string) =>
  (await readAll<Entry>(db, userId, ENTRY_COLUMNS)).reverse();

export type ImportResult = 'created' | 'exists' | 'repeat';
/** Merge a list into the log: new acts are added, known ones filled. An entry without a send time keeps none. */
export async function importEntries(
  db: SupabaseClient,
  userId: string,
  entries: NewEntry[],
  doneBy: string,
  dryRun = false,
): Promise<{ created: number; merged: number; results: ImportResult[] }> {
  type Act = { old?: Entry; now: Fields; at: number };
  const acts = new Map<string, Act>();
  // ponytail: reads the whole log, a few thousand rows at most; look the keys up in chunks if one ever grows past that.
  for (const { dedupe_key, ...old } of await readAll<Entry & Keys>(db, userId, ENTRY_COLUMNS + ', dedupe_key'))
    acts.set(dedupe_key, { old, now: old, at: -1 });
  const results = entries.map((e, at): ImportResult => {
    const row = fieldsOf(e, doneBy, null);
    const key = keysFor(row).dedupe_key;
    const act = acts.get(key);
    if (!act) {
      acts.set(key, { now: row, at });
      return 'created';
    }
    act.now = merge(act.now, row);
    if (act.at >= 0) return 'repeat';
    act.at = at;
    return 'exists';
  });
  if (!dryRun) {
    const late: Fields[] = []; // to be merged into what another tool wrote meanwhile
    const touched = [...acts.values()].filter((a) => a.at >= 0);
    const fresh = touched.filter((a) => !a.old).map((a) => ({ a, keys: keysFor(a.now) }));
    if (fresh.length) {
      const saved = must<{ dedupe_key: string }[] | null>(
        await db
          .from(TABLE)
          .upsert(
            fresh.map(({ a, keys }) => ({ ...a.now, ...keys, user_id: userId })),
            { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true },
          )
          .select('dedupe_key'),
      );
      const made = new Set(saved?.map((r) => r.dedupe_key));
      // Logged by another tool since the read above.
      for (const { a, keys } of fresh)
        if (!made.has(keys.dedupe_key)) {
          results[a.at] = 'exists';
          late.push(a.now);
        }
    }
    const known = touched.flatMap(({ old, now }) =>
      old && JSON.stringify(old) !== JSON.stringify(now) ? [{ old, now: now as Entry }] : [],
    );
    for (let i = 0; i < known.length; i += 10)
      await Promise.all(
        known.slice(i, i + 10).map(async ({ old, now }) => {
          const { entry, clash } = await change(db, userId, old, now);
          if (!entry && clash === undefined) late.push(now);
        }),
      );
    for (const now of late) {
      const cur = await byKey(db, userId, keysFor(now).dedupe_key);
      if (!cur) throw busy();
      const { entry, clash } = await change(db, userId, cur, merge(cur, now));
      if (!entry && clash === undefined) throw busy(); // the import can be run again, nothing is added twice
    }
  }
  const count = (r: ImportResult) => results.filter((x) => x === r).length;
  return { created: count('created'), merged: count('exists'), results };
}

// ---- Reading ----

export const DEFAULT_TZ = 'Asia/Kolkata';
export const isTimeZone = (tz: string) => {
  try {
    return !!new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    return false;
  }
};
/** "2026-12-25 05:30:00" on the clocks of that zone. */
const clock = (tz: string) => {
  const f = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' });
  return (at: Date | string) => f.format(new Date(at));
};
const nextDay = (day: string, n = 1) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
/** The moment a calendar day starts in a time zone. */
export function dayStart(day: string, tz: string): string {
  const wall = clock(tz);
  const utc = Date.parse(day);
  const offset = (t: number) => Date.parse(wall(new Date(t)).replace(' ', 'T') + 'Z') - t;
  return new Date(utc - offset(utc - offset(utc))).toISOString(); // twice: the first guess may be on the other side of a clock change
}

/** A value inside PostgREST's or(): quoted, so a comma or a bracket in it is text. */
export const quoted = (v: string) => '"' + v.replace(/[\\"]/g, '\\$&') + '"';
/** The same for a "contains" search: % and _ are text too, and * (PostgREST's own %) matches one character. */
export const containing = (v: string) => quoted('%' + v.replace(/[\\%_]/g, '\\$&').replace(/\*/g, '_') + '%');

const WAITING: readonly Status[] = ['sent', 'applied', 'no_reply'];
export interface ListQuery {
  kind?: Kind[];
  status?: Status[];
  company?: string;
  q?: string;
  from?: string;
  to?: string;
  due?: boolean;
  sort: 'newest' | 'oldest' | 'company' | 'followup';
  limit: number;
  offset: number;
  tz: string;
}

export async function listEntries(db: SupabaseClient, userId: string, f: ListQuery) {
  const rows = (head: boolean) => {
    let q = db.from(TABLE).select(ENTRY_COLUMNS, { count: 'exact', head }).eq('user_id', userId);
    if (f.kind) q = q.in('kind', f.kind);
    if (f.status) q = q.in('status', f.status);
    if (f.company) q = q.or('company.ilike.' + containing(f.company));
    if (f.q) {
      const has = '.ilike.' + containing(f.q);
      q = q.or(['person_name', 'company', 'job_title', 'notes', 'person_email'].map((c) => c + has).join(','));
    }
    // The day it was sent, or logged when the send time is not known: coalesce(sent_at, created_at).
    for (const [op, day] of [
      ['gte', f.from],
      ['lt', f.to && nextDay(f.to)],
    ])
      if (day) {
        const at = `${op}.${quoted(dayStart(day, f.tz))}`;
        q = q.or(`sent_at.${at},and(sent_at.is.null,created_at.${at})`);
      }
    if (f.due) q = q.in('status', WAITING).lte('followup_due', clock(f.tz)(new Date()).slice(0, 10));
    return q;
  };
  let q = rows(false);
  if (f.sort === 'company') q = q.order('company_key', { nullsFirst: false });
  if (f.sort === 'followup') q = q.order('followup_due', { nullsFirst: false });
  // Newest means last logged; the rows of one import share that moment, so their send time orders them.
  const ascending = f.sort === 'oldest';
  const { data, error, count } = await q
    .order('created_at', { ascending })
    .order('sent_at', { ascending, nullsFirst: false })
    .order('id')
    .range(f.offset, f.offset + f.limit - 1);
  // PGRST103: the page starts after the last row.
  if (error?.code === 'PGRST103') {
    const all = await rows(true);
    if (all.error) throw all.error;
    return { entries: [], total: all.count ?? 0 };
  }
  return { entries: must<Entry[] | null>({ data, error }) ?? [], total: count ?? 0 };
}

export const GROUPS = ['dm', 'mail', 'linkedin_apply', 'yc_apply', 'careers_apply'] as const;
export type Group = (typeof GROUPS)[number];
type Counts = { today: number; week: number; total: number };
export interface Stats extends Counts {
  byKind: Record<Group, Counts>;
  replies: number;
  due: number;
}
const GROUP: Record<Kind, Group | null> = {
  linkedin_dm: 'dm',
  linkedin_connect: 'dm',
  cold_mail: 'mail',
  gmail_draft: 'mail',
  linkedin_apply: 'linkedin_apply',
  yc_apply: 'yc_apply',
  careers_apply: 'careers_apply',
  followup: null,
  other: null,
};

/** Counts over what was done, by the day in `tz` it was sent (or logged, when the send time is not known). */
export async function outreachStats(db: SupabaseClient, userId: string, tz: string, now = new Date()): Promise<Stats> {
  const rows = await readAll<Entry>(db, userId, 'kind, status, sent_at, created_at, followup_due, last_reply_at');
  const wall = clock(tz);
  const today = wall(now).slice(0, 10);
  const weekAgo = nextDay(today, -6);
  const zero = (): Counts => ({ today: 0, week: 0, total: 0 });
  const stats: Stats = {
    ...zero(),
    byKind: Object.fromEntries(GROUPS.map((g) => [g, zero()])) as Stats['byKind'],
    replies: 0,
    due: 0,
  };
  for (const r of rows) {
    if (!wentOut(r)) continue;
    const day = wall(r.sent_at ?? r.created_at).slice(0, 10);
    const group = GROUP[r.kind];
    for (const c of group ? [stats, stats.byKind[group]] : [stats]) {
      c.total++;
      if (day === today) c.today++;
      if (day >= weekAgo && day <= today) c.week++;
    }
    if (r.last_reply_at || r.status === 'replied' || r.status === 'interview') stats.replies++;
    if (r.followup_due && r.followup_due <= today && WAITING.includes(r.status)) stats.due++;
  }
  return stats;
}

export type By = 'profile' | 'email' | 'job' | 'company';
/** Only a real link has a key here: a bare name or a job number would find nothing and read as "not done yet". */
const linkOnly = (key: (raw: string) => string | null) => (raw: string) =>
  /^(https?:\/\/[^\s/]+\.\S+|[^\s/]+\.[^\s/]+\/\S+)$/i.test(raw) ? key(raw) : null;
export const ASKED: Record<By, (raw: string) => string | null> = {
  profile: linkOnly(profileKey),
  // "Asha Rao <asha@acme.com>" is how a mail header writes it.
  email: (raw) => {
    const key = emailKey(/<([^<>]+)>\s*$/.exec(raw)?.[1] ?? raw);
    return z.email().safeParse(key).success ? key : null;
  },
  job: linkOnly(jobUrlKey),
  company: companyNameKey,
};
/** What the log already holds for these keys. `done`: the person, the address or the job was reached, not only planned. */
export async function checkEntries(db: SupabaseClient, userId: string, asked: Partial<Record<By, string>>) {
  const find = async (by: By[]) => {
    const or = by.flatMap((b) => (asked[b] ? [`${b}_key.eq.${quoted(asked[b])}`] : []));
    if (!or.length) return [];
    return (
      must<(Entry & Keys)[] | null>(
        await db
          .from(TABLE)
          .select(ENTRY_COLUMNS + ', profile_key, email_key, job_key, company_key')
          .eq('user_id', userId)
          .or(or.join(','))
          .order('created_at', { ascending: false })
          .limit(50),
      ) ?? []
    );
  };
  // Apart, so a company with many rows never pushes the person or the job itself off the list.
  const [exact, company] = await Promise.all([find(['profile', 'email', 'job']), find(['company'])]);
  const rows = [...new Map([...exact, ...company].map((r) => [r.id, r])).values()].slice(0, 50);
  const matches = rows
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map(({ profile_key, email_key, job_key, company_key, ...entry }) => {
      const has: Record<By, string | null> = {
        profile: profile_key,
        email: email_key,
        job: job_key,
        company: company_key,
      };
      return { ...entry, by: (Object.keys(has) as By[]).filter((b) => asked[b] && has[b] === asked[b]) };
    });
  return { exists: matches.length > 0, done: exact.some(wentOut), matches };
}
