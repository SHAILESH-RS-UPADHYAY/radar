// The two tables of migration 052 over plain arrays: the filters the outreach code uses, the unique act per user, and
// PostgREST's 1000 rows a read. Every query is recorded, so a test can ask which user it was for.
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

export type Row = Record<string, unknown>;
const MISSING = { error: { code: 'PGRST205', message: 'Could not find the table in the schema cache' } };

let next = 0; // across databases, so no two tests share an id

export function outreachDb({ missing = false } = {}) {
  const tables: Record<string, Row[]> = { outreach_log: [], agent_keys: [], audit_log: [] };
  const add = (table: string, row: Row) => {
    const n = ++next;
    const made = {
      id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      created_at: new Date(Date.now() - 1000 + n / 1000).toISOString(),
      ...(table === 'outreach_log' && { updated_at: 'v' + n }),
      ...(table === 'agent_keys' && { last_used_at: null, revoked_at: null }),
      ...row,
    };
    tables[table].push(made);
    return made;
  };
  const taken = (row: Row, but?: Row) =>
    row.dedupe_key !== undefined &&
    tables.outreach_log.some((r) => r !== but && r.user_id === row.user_id && r.dedupe_key === row.dedupe_key);
  const CLASH = { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };

  const answer = (q: Recorded) => {
    const rows = tables[q.table];
    if (!rows) return { data: null };
    if (missing) return MISSING;
    const arg = (method: string) => q.calls.find((c) => c[0] === method)?.slice(1) as never[] | undefined;
    const one = q.calls.some((c) => c[0] === 'single' || c[0] === 'maybeSingle');
    const give = (hits: Row[]) => {
      const copy = structuredClone(hits);
      return { data: one ? (copy[0] ?? null) : copy, count: copy.length };
    };
    const insert = arg('insert');
    if (insert) return taken(insert[0]) ? CLASH : give([add(q.table, insert[0])]);
    const upsert = arg('upsert');
    if (upsert) return give((upsert[0] as Row[]).filter((r) => !taken(r)).map((r) => add(q.table, r)));

    let hits = rows.filter((r) =>
      q.calls.every(([method, column, value]) => {
        const v = r[column as string];
        if (method === 'eq' || method === 'is') return v === value;
        if (method === 'in') return (value as unknown[]).includes(v);
        if (method === 'lte') return v != null && String(v) <= String(value);
        // Only what the check asks: a_key.eq."…",b_key.eq."…". A list's own or() is read from the recording.
        if (method === 'or' && String(column).includes('_key.eq.'))
          return [...String(column).matchAll(/(\w+)\.eq\."((?:[^"\\]|\\.)*)"/g)].some(
            ([, c, x]) => r[c] === x.replace(/\\(.)/g, '$1'),
          );
        return true;
      }),
    );
    if (arg('delete')) {
      tables[q.table] = rows.filter((r) => !hits.includes(r));
      return give(hits);
    }
    const update = arg('update') as Row[] | undefined;
    if (update) {
      if (hits.some((r) => taken({ ...r, ...update[0] }, r))) return CLASH;
      hits.forEach((r) => Object.assign(r, update[0]));
      return give(hits);
    }
    const total = hits.length;
    const range = arg('range') as number[] | undefined;
    hits = hits.slice(range?.[0] ?? 0, Math.min((range?.[1] ?? Infinity) + 1, (range?.[0] ?? 0) + 1000));
    return { ...give(hits), count: total };
  };
  const { db, log } = fakeDb(answer);
  return { db, log, tables, add };
}
