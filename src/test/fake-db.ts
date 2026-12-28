import type { SupabaseClient } from '@supabase/supabase-js';

export type Row = Record<string, unknown>;
const PRIMARY_KEY: Record<string, string> = { gmail_links: 'user_id', source_state: 'source' };

/** The PostgREST calls the Gmail code makes, over plain arrays (changed in place, so a test reads them back). */
export function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let columns: string[] | null = null;
    let change: Row | null = null;
    const run = () => {
      const hits = rows.filter((r) => filters.every((f) => f(r)));
      if (change) hits.forEach((r) => Object.assign(r, change));
      // Only what was asked for comes back: code that forgot to select a column sees undefined, as it would live.
      return hits.map((r) => (columns ? Object.fromEntries(columns.map((c) => [c, r[c]])) : { ...r }));
    };
    const query = {
      select(list: string) {
        columns = list.includes('(') ? null : list.split(',').map((c) => c.trim());
        return query;
      },
      eq(column: string, value: unknown) {
        filters.push((r) => r[column] === value);
        return query;
      },
      neq(column: string, value: unknown) {
        filters.push((r) => r[column] !== value);
        return query;
      },
      in(column: string, values: unknown[]) {
        filters.push((r) => values.includes(r[column]));
        return query;
      },
      /** Only a trailing % (a prefix match), the one form the app uses. */
      like(column: string, pattern: string) {
        filters.push((r) => String(r[column] ?? '').startsWith(pattern.replace(/%$/, '')));
        return query;
      },
      is(column: string, value: unknown) {
        filters.push((r) => (r[column] ?? null) === value);
        return query;
      },
      // Every row, whatever the page: a test that counts pages needs a fake of its own.
      range: () => query,
      limit: () => query,
      order: () => query,
      update(values: Row) {
        change = values;
        return query;
      },
      async upsert(row: Row) {
        const pk = PRIMARY_KEY[table];
        const had = rows.find((r) => r[pk] === row[pk]);
        if (had) Object.assign(had, row);
        else rows.push({ ...row });
        return { data: null, error: null };
      },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (done: (r: { data: Row[]; error: null }) => unknown) =>
        Promise.resolve({ data: run(), error: null }).then(done),
    };
    return query;
  };
  return { from } as unknown as SupabaseClient;
}
