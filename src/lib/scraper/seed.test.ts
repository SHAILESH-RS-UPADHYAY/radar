import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, methods, type Recorded } from '@/lib/supabase/fake';
import { COMPANY_SEEDS } from './companies';
import { ensureCompaniesSeeded } from './seed';

const board = (s: { ats_provider: string; ats_identifier: string | null }) =>
  s.ats_provider + ':' + (s.ats_identifier || '').toLowerCase().split('?')[0];

describe('the seed list', () => {
  it('names no company twice and no board twice', () => {
    const twice = (keys: string[]) => keys.filter((k, i) => keys.indexOf(k) !== i);
    expect(twice(COMPANY_SEEDS.map((s) => s.name.toLowerCase()))).toEqual([]);
    expect(twice(COMPANY_SEEDS.filter((s) => s.ats_identifier).map(board))).toEqual([]);
  });

  it('gives every company with a board a link that holds the name of that board', () => {
    const added = COMPANY_SEEDS.filter((s) => ['Riot Games', 'Kwalee', 'talabat (Delivery Hero)'].includes(s.name));
    expect(added.map((s) => [s.careers_url, s.ats_identifier])).toEqual([
      ['https://job-boards.greenhouse.io/riotgames', 'riotgames'],
      ['https://jobs.eu.lever.co/kwalee', 'eu:kwalee'],
      ['https://jobs.smartrecruiters.com/DeliveryHero', 'DeliveryHero?country=ae'],
    ]);
  });
});

describe('seeding a table that already reads a seed’s board', () => {
  afterEach(() => vi.restoreAllMocks());
  const row = (
    id: string,
    name: string,
    ats_provider: string,
    ats_identifier: string,
    source: string | null,
    is_active = true,
  ) => ({
    id,
    name,
    ats_provider,
    ats_identifier,
    careers_url: 'https://example.com/' + ats_identifier,
    category: 'Startup',
    source,
    is_active,
  });
  const seeded = async (rows: ReturnType<typeof row>[]) => {
    const { db, log } = fakeDb((q) => (q.table === 'companies' && methods(q).includes('select') ? { data: rows } : {}));
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    const boards = await ensureCompaniesSeeded(db);
    const sent = (method: string) =>
      log.filter((q) => methods(q).includes(method)).map((q: Recorded) => q.calls.find((c) => c[0] === method)![1]);
    return {
      boards,
      inserted: (sent('insert') as { name: string }[]).map((r) => r.name),
      updates: log
        .filter((q) => methods(q).includes('update'))
        .map((q) => ({
          ...(q.calls.find((c) => c[0] === 'update')![1] as object),
          id: q.calls.find((c) => c[0] === 'eq')![2],
        })),
      said: said.mock.calls.map((c) => c.join(' ')),
    };
  };

  it('adds no second row, and gives a board from the public list the seed’s name, place and pace', async () => {
    const { inserted, updates, said } = await seeded([
      row('1', 'Riotgames', 'greenhouse', 'riotgames', 'jba'),
      row('2', 'Epic Games, Inc.', 'greenhouse', 'EpicGames', 'startupmap'),
    ]);
    expect(inserted).toContain('Roblox');
    expect(inserted).not.toContain('Riot Games');
    expect(inserted).not.toContain('Epic Games');
    // The row RADAR found by itself keeps its name: only the public list names boards after their address.
    expect(updates).toEqual([
      {
        id: '1',
        name: 'Riot Games',
        careers_url: 'https://job-boards.greenhouse.io/riotgames',
        category: 'MNC',
        country: 'USA',
        city: 'Los Angeles',
        source: null,
        is_active: true,
      },
    ]);
    expect(said).toContain('[SEED] Riotgames is Riot Games now');
  });

  it('leaves a whole board alone when the seed reads a part of it', async () => {
    const { inserted, updates } = await seeded([row('3', 'Deliveryhero', 'smartrecruiters', 'DeliveryHero', 'jba')]);
    expect(inserted).not.toContain('talabat (Delivery Hero)');
    expect(updates).toEqual([]);
  });

  it('adds the part when the table does not have the board', async () => {
    const { inserted, boards } = await seeded([]);
    expect(inserted).toContain('talabat (Delivery Hero)');
    // The public list asks for the whole board by name: it is held, so the list adds no second row for it.
    expect(boards).toContain('smartrecruiters:deliveryhero?country=ae');
    expect(boards).toContain('smartrecruiters:deliveryhero');
  });

  it('reads a seed’s board again when the row that holds it was retired, whatever added that row', async () => {
    const { inserted, updates, said } = await seeded([
      row('2', 'Epic Games, Inc.', 'greenhouse', 'EpicGames', 'startupmap', false),
    ]);
    expect(inserted).not.toContain('Epic Games');
    expect(updates).toMatchObject([{ id: '2', name: 'Epic Games', source: null, is_active: true }]);
    expect(said).toContain('[SEED] Epic Games, Inc. is Epic Games now');
  });

  it('adds the part when the whole board’s row was retired, and leaves that row as it is', async () => {
    const { inserted, updates } = await seeded([
      row('3', 'Deliveryhero', 'smartrecruiters', 'DeliveryHero', 'jba', false),
    ]);
    expect(inserted).toContain('talabat (Delivery Hero)');
    expect(updates).toEqual([]);
  });

  it('takes the row that is read for a board, not a retired one that came first', async () => {
    const { inserted, updates } = await seeded([
      row('1', 'Riot (old)', 'greenhouse', 'riotgames', null, false),
      row('2', 'Riot Games Inc', 'greenhouse', 'riotgames', 'startupmap'),
    ]);
    expect(inserted).not.toContain('Riot Games');
    expect(updates).toEqual([]);
  });
});
