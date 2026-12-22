// Every column a query reads exists in the migrations. The fake databases answer any name, so a wrong one passes every
// other test: Recon asked for match_scores.created_at, which no migration adds, and found nothing on the live server.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { COMPANY_SEEDS, MORE_ALERT_SEEDS } from '@/lib/scraper/companies';
import { BOARD_PROVIDERS } from '@/types';

const DIR = 'supabase/migrations';
const sql = readdirSync(DIR)
  .sort()
  .map((f) => readFileSync(join(DIR, f), 'utf8').replace(/--.*$/gm, ''))
  .join('\n');
const tables: Record<string, Set<string>> = {};
for (const [, name, body] of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?(\w+) \(([\s\S]*?)\n\);/gi))
  tables[name] ??= new Set([...body.matchAll(/^\s+"?(\w+)"?\s/gm)].map((m) => m[1]));
for (const [, name, body] of sql.matchAll(/ALTER TABLE (?:IF EXISTS )?(?:public\.)?(\w+)([\s\S]*?);/gi))
  for (const [, what, column] of body.matchAll(/(ADD|DROP) COLUMN (?:IF (?:NOT )?EXISTS )?"?(\w+)/gi))
    tables[name]?.[what.toUpperCase() === 'ADD' ? 'add' : 'delete'](column);

/** "a, b, jobs!inner(c, d)" → what the migrations do not have. */
function missing(table: string, select: string): string[] {
  const parts = select.match(/[^,(]+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?/g) || [];
  return parts.flatMap((part) => {
    const [, name, inside] = /^\s*(?:\w+:)?([\w*]+)[^(]*(?:\(([\s\S]*)\))?\s*$/.exec(part) || [];
    if (inside !== undefined) return missing(name, inside);
    return !name || name === '*' || name === 'count' || tables[table]?.has(name) ? [] : [`${table}.${name}`];
  });
}

const files = ['src', 'scripts'].flatMap((d) =>
  readdirSync(d, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .map((f) => join(d, f)),
);

it('reads only columns the migrations have', () => {
  let read = 0;
  const bad = files.flatMap((file) => {
    const code = readFileSync(file, 'utf8');
    const text = (arg: string) =>
      /^['`]/.test(arg) ? arg.slice(1, -1) : new RegExp(`const ${arg} =\\s*['\`]([^'\`$]*)['\`];`).exec(code)?.[1];
    const queries = [
      ...[...code.matchAll(/\.from\('(\w+)'\)\s*\.select\(\s*('[^']*'|`[^`$]*`|\w+)/g)].map((m) => [m[1], text(m[2])]),
      // every() and newPage() (src/lib/discovery/reads.ts) take the select of match_scores as an argument.
      ...[...code.matchAll(/(?<!\.)\bevery\((?:\s*\w+,){2}\s*('[^']*'|\w+)/g)].map((m) => ['match_scores', text(m[1])]),
    ] as [string, string | undefined][];
    return queries.flatMap(([table, select]) => {
      if (select === undefined) return [];
      read++;
      return missing(table, select).map((c) => `${file}: ${c}`);
    });
  });
  expect(bad).toEqual([]);
  // A change of style that hides the queries from this test fails here.
  expect(read).toBeGreaterThan(100);
});

// A source the table's list does not know is refused when its row is added, and the seed only says it waits for
// its migration: without this test a forgotten migration would look like a pending one for good.
it('the newest list of sources in the migrations has every source the code adds', () => {
  const lists = [...sql.matchAll(/ADD CONSTRAINT companies_ats_provider_check CHECK \(ats_provider IN \(([^)]*)\)/g)];
  const known = new Set([...lists.at(-1)![1].matchAll(/'(\w+)'/g)].map((m) => m[1]));
  const used = [...BOARD_PROVIDERS, ...[...COMPANY_SEEDS, ...MORE_ALERT_SEEDS].map((s) => s.ats_provider)];
  expect([...new Set(used)].filter((name) => !known.has(name))).toEqual([]);
  expect(known.size).toBeGreaterThan(40);
});
