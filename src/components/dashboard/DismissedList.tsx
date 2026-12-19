'use client';

import { useState } from 'react';

type Api = (url: string, init?: RequestInit) => Promise<Response>;
type Row = {
  id: string;
  status_changed_at: string;
  /** Why RADAR hid it, when RADAR did. */
  notes: string | null;
  jobs: { title: string; employer: string | null; companies: { name: string } | { name: string }[] };
};

/** What you or RADAR dismissed in the last 14 days (a closed empty tab, NOT FOR ME), each with UNDO. */
export function DismissedList({ api, onRestored }: { api: Api; onRestored: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const res = await api('/api/vault?dismissedSince=' + encodeURIComponent(since)).catch(() => null);
    if (!res?.ok) return setError('Could not load the dismissed jobs.');
    const data = (await res.json()) as { dismissed: Row[] };
    setRows(data.dismissed.sort((a, b) => b.status_changed_at.localeCompare(a.status_changed_at)));
  };
  const undo = async (id: string) => {
    const res = await api('/api/vault', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: [id], status: 'new' }),
    }).catch(() => null);
    if (!res?.ok) return setError('Undo failed. Try again.');
    setRows((r) => r?.filter((x) => x.id !== id) ?? null);
    onRestored();
  };

  if (!rows)
    return (
      <button
        type="button"
        onClick={load}
        className="mb-6 ml-3 border border-phosphor/20 px-3 py-2 font-mono text-[11px] tracking-[0.2em] text-dim transition-colors hover:text-phosphor"
      >
        DISMISSED (14 DAYS)
      </button>
    );
  return (
    <div className="mb-6 border border-phosphor/20 p-4">
      <div className="mb-2 flex justify-between font-mono text-[11px] tracking-[0.2em] text-dim">
        <span>DISMISSED · {rows.length}</span>
        <button type="button" onClick={() => setRows(null)} className="hover:text-phosphor">
          HIDE
        </button>
      </div>
      {error && <p className="font-mono text-xs text-hud-red">{error}</p>}
      {!rows.length && <p className="font-mono text-xs text-dim">Nothing dismissed in the last 14 days.</p>}
      <ul className="divide-y divide-phosphor/10">
        {rows.map((r) => {
          const c = Array.isArray(r.jobs.companies) ? r.jobs.companies[0] : r.jobs.companies;
          return (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate text-white">
                {r.jobs.employer || c?.name} · <span className="text-dim">{r.jobs.title}</span>
                {r.notes?.startsWith('Hidden: ') && (
                  <span className="block truncate font-mono text-[10px] text-dim">{r.notes}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => undo(r.id)}
                className="shrink-0 border border-phosphor/40 px-2 py-1 font-mono text-[10px] tracking-[0.2em] text-phosphor"
              >
                UNDO
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
