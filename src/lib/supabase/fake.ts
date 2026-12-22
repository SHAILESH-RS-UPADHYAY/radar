/* eslint-disable @typescript-eslint/no-explicit-any */
// A stand-in for the Supabase client in tests. Every call on a query is recorded, and awaiting the query gives what
// `answer` returns for it (default: no rows, no error).
import type { SupabaseClient } from '@supabase/supabase-js';

export type Recorded = { table: string; rpc?: string; calls: [string, ...unknown[]][] };
type Answer = { data?: unknown; error?: unknown; count?: number | null };

export function fakeDb(answer: (q: Recorded) => Answer | void = () => {}) {
  const log: Recorded[] = [];
  const builder = (q: Recorded): any =>
    new Proxy(() => {}, {
      get(_, prop: string) {
        if (prop === 'then')
          return (ok: (r: Answer) => unknown, fail: (e: unknown) => unknown) =>
            Promise.resolve()
              .then(() =>
                refused(q)
                  ? { data: null, error: { code: '42703', message: 'an update with or() cannot select()' } }
                  : { data: null, error: null, ...(answer(q) || {}) },
              )
              .then(ok, fail);
        return (...args: unknown[]) => (q.calls.push([prop, ...args]), builder(q));
      },
    });
  const start = (q: Recorded) => (log.push(q), builder(q));
  const db = {
    from: (table: string) => start({ table, calls: [] }),
    rpc: (fn: string, args?: unknown) => start({ table: '', rpc: fn, calls: [['rpc', args]] }),
  };
  return { db: db as unknown as SupabaseClient, log };
}

/** PostgREST 12 applies `or` to the rows an update or delete gives back as well, and fails: count them instead. */
const refused = (q: Recorded) => {
  const all = q.calls.map((c) => c[0]);
  return all.includes('or') && all.includes('select') && (all.includes('update') || all.includes('delete'));
};

/** Whether the query made this call with exactly these arguments. */
export const called = (q: Recorded, method: string, ...args: unknown[]) =>
  q.calls.some((c) => c[0] === method && JSON.stringify(c.slice(1)) === JSON.stringify(args));
/** The methods a query called, in order. */
export const methods = (q: Recorded) => q.calls.map((c) => c[0]);
