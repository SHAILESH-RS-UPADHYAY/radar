import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { KINDS, NewEntry, STATUSES } from './entry';
import { GUIDE } from './guide';

it('names every kind, status, field and endpoint, and only endpoints that exist', () => {
  for (const word of [...KINDS, ...STATUSES, ...Object.keys(NewEntry.shape)])
    expect(GUIDE).toMatch(new RegExp(`\\b${word}\\b`));
  const named = [...GUIDE.matchAll(/^## .*: (GET|POST|PATCH) \/api\/(\S+)$/gm)].map((m) => `${m[1]} ${m[2]}`);
  expect(named).toEqual([
    'GET outreach/check',
    'GET outreach',
    'POST outreach',
    'PATCH outreach/:id',
    'POST outreach/import',
    'GET outreach/export',
    'GET outreach/guide',
  ]);
  for (const n of named)
    expect(existsSync(`src/app/api/${n.split(' ')[1].replace(':id', '[id]')}/route.ts`), n).toBe(true);
});

it('gives examples the log accepts', () => {
  const bodies = [...GUIDE.matchAll(/-d '(.*)'/g)].map((m) => JSON.parse(m[1]));
  expect(bodies).toHaveLength(3);
  expect(NewEntry.safeParse(bodies[0]).success).toBe(true);
  expect(NewEntry.safeParse(bodies[2].entries[0]).success).toBe(true);
});
