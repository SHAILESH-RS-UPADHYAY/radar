/* eslint-disable @typescript-eslint/no-explicit-any */
// DRY RUN, SELECT only: alert-email jobs whose monthly pay is stored without its period, so payLpa reads it as a
// month's again (×12 twice when ingest had already multiplied it). Re-reads each card's own text with today's parser
// and writes the reversible backfill (supabase/migrations/033_backfill_salary_period.sql) for the owner to apply.
//   ssh radar "docker exec supabase-db psql -U postgres -d postgres -At -c '<the SELECT below>'" > rows.json
//   npx tsx scripts/pay-backfill-dry-run.mts rows.json

import { readFileSync, writeFileSync } from 'node:fs';
import { ALERT_SOURCES } from '@/lib/scraper/alert-email';
import { salaryIn } from '@/lib/scraper/utils';
import { belowPayFloor, payLpa } from '@/lib/vault/filters';

// The rows come from one read-only SELECT on the Oracle database (psql over `ssh radar`, see the header), saved as
// JSON: .env.local points at the old cloud project, not the live one.
//   SELECT json_agg(t) FROM (SELECT j.id, j.title, j.employer, j.description, j.salary_min, j.salary_max,
//     j.salary_currency, j.salary_period FROM jobs j JOIN companies c ON c.id = j.company_id
//     WHERE c.ats_provider IN (<ALERT_SOURCES>) AND j.salary_currency = 'INR' AND j.salary_period IS NULL
//     AND (j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)) t;
void ALERT_SOURCES;
const file = process.argv[2];
if (!file) throw new Error('usage: pay-backfill-dry-run.mts <rows.json>');
const raw = readFileSync(file, 'utf8');
const rows: any[] = JSON.parse(raw.slice(raw.indexOf('[')));

type Fix = { id: string; employer: string; title: string; min: number | null; max: number | null; newMin: number | null; newMax: number | null; kind: 'already-yearly' | 'raw-monthly' };
const fixes: Fix[] = [];
for (const j of rows) {
  if (!j.salary_min && !j.salary_max) continue;
  const text: string = j.description || '';
  const pay = salaryIn(text);
  if (pay.period !== 'month') continue;
  const stored = Math.max(j.salary_min || 0, j.salary_max || 0);
  const yearly = Math.max(pay.min || 0, pay.max || 0);
  // Stored ×12 already (since b33b9f4): only the period is missing. Stored as the month's figure (before it): ×12 too.
  // Placeholder figures ("₹1 a month") are no pay: under ₹50k a year they are left alone. Exact matches only.
  if (yearly < 50_000) continue;
  const kind = stored === yearly ? 'already-yearly' : stored * 12 === yearly ? 'raw-monthly' : null;
  if (!kind) continue;
  fixes.push({
    id: j.id,
    employer: j.employer || '',
    title: j.title,
    min: j.salary_min,
    max: j.salary_max,
    newMin: kind === 'raw-monthly' && j.salary_min ? j.salary_min * 12 : j.salary_min,
    newMax: kind === 'raw-monthly' && j.salary_max ? j.salary_max * 12 : j.salary_max,
    kind,
  });
}

const asJob = (min: number | null, max: number | null, period: string | null) =>
  ({ job: { salary_min: min, salary_max: max, salary_currency: 'INR', salary_period: period } }) as any;
let intoFloor = 0;
let outOfFloor = 0;
for (const f of fixes) {
  const before = belowPayFloor(asJob(f.min, f.max, null));
  const after = belowPayFloor(asJob(f.newMin, f.newMax, 'month'));
  if (!before && after) intoFloor++;
  if (before && !after) outOfFloor++;
}
const lpa = (min: number | null, max: number | null, p: string | null) => payLpa(asJob(min, max, p))?.toFixed(1) ?? '-';
console.log(`INR alert jobs with pay and no period (Oracle): ${rows.length}`);
console.log(`Monthly pay to fix: ${fixes.length} (already ×12, period only: ${fixes.filter((f) => f.kind === 'already-yearly').length}; stored as a month's figure, ×12 and period: ${fixes.filter((f) => f.kind === 'raw-monthly').length})`);
console.log(`Pay under the floor: ${intoFloor} move in, ${outOfFloor} move out`);
console.log('\njob id | company | stored min-max | read today (LPA) | after (min-max, LPA)');
for (const f of fixes.slice(0, 10))
  console.log(`${f.id} | ${f.employer} | ${f.min}-${f.max} | ${lpa(f.min, f.max, null)} | ${f.newMin}-${f.newMax}, ${lpa(f.newMin, f.newMax, 'month')}`);

// The backfill, not applied: backup columns first, then the fix, for exactly these ids.
const values = (list: Fix[]) => list.map((f) => `'${f.id}'`).join(',\n    ') || 'NULL';
writeFileSync(
  'supabase/migrations/033_backfill_salary_period.sql',
  `-- Backfill for monthly pay read as a month's twice (2026-12-21). NOT APPLIED until the owner says "go".
-- Made by scripts/pay-backfill-dry-run.mts from the live rows: ${fixes.length} alert-email jobs whose card says "a month".
--   already ×12 at ingest: the period is set, the pay stays.
--   stored as the month's figure: the pay is multiplied by 12 and the period set.
-- The old values are kept in backup columns first. Safe to run twice: a fixed row has a period, so it is skipped.
--
-- Rollback:
--   UPDATE jobs SET salary_min = salary_min_before_033, salary_max = salary_max_before_033, salary_period = NULL
--     WHERE backfilled_033;
--   ALTER TABLE jobs DROP COLUMN salary_min_before_033, DROP COLUMN salary_max_before_033, DROP COLUMN backfilled_033;

BEGIN;
ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS salary_min_before_033 integer,
  ADD COLUMN IF NOT EXISTS salary_max_before_033 integer,
  ADD COLUMN IF NOT EXISTS backfilled_033 boolean NOT NULL DEFAULT false;

UPDATE jobs SET salary_min_before_033 = salary_min, salary_max_before_033 = salary_max, backfilled_033 = true
  WHERE salary_period IS NULL AND id IN (
    ${values(fixes)}
  );

UPDATE jobs SET salary_period = 'month'
  WHERE backfilled_033 AND salary_period IS NULL AND id IN (
    ${values(fixes.filter((f) => f.kind === 'already-yearly'))}
  );

UPDATE jobs SET salary_min = salary_min * 12, salary_max = salary_max * 12, salary_period = 'month'
  WHERE backfilled_033 AND salary_period IS NULL AND id IN (
    ${values(fixes.filter((f) => f.kind === 'raw-monthly'))}
  );
COMMIT;
`,
);
console.log('\nWrote supabase/migrations/033_backfill_salary_period.sql (not applied).');
