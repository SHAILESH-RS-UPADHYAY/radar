'use client';

import { useState, type FormEvent } from 'react';

type Api = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * A job you applied to outside RADAR: its link, company and title. Saved as applied (C2 · OPS), so RADAR never opens
 * the same posting or role again.
 */
export function AddApplied({ api, onAdded }: { api: Api; onAdded: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const url = String(f.get('url') || '').trim();
    const company = String(f.get('company') || '').trim();
    const title = String(f.get('title') || '').trim();
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/apply/adopt', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url, title, heading: title, siteName: company, company }),
      });
      const made = res.ok ? ((await res.json()) as { matchId?: string; appliedAt?: string | null }) : null;
      if (!made?.matchId) throw new Error(res.ok ? 'no job made' : 'HTTP ' + res.status);
      // One logged already keeps its stage and date, and lists you as one more source of it.
      const set = await api('/api/vault', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ids: [made.matchId],
          status: 'applied',
          source: 'manual',
          ...(made.appliedAt ? {} : { sourceUrl: url }),
        }),
      });
      if (!set.ok) throw new Error('HTTP ' + set.status);
      setOpen(false);
      onAdded(made.appliedAt ? `Already logged: ${company} · ${title}.` : `Logged ${company} · ${title} in C2 · OPS.`);
    } catch (err) {
      setError('Not saved: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const field =
    'w-full border border-phosphor/25 bg-black/40 px-3 py-2 font-mono text-sm text-white outline-none focus:border-phosphor';
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-6 border border-phosphor/30 px-3 py-2 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10"
      >
        + ADD APPLIED JOB BY URL
      </button>
    );
  return (
    <form onSubmit={submit} className="mb-6 grid gap-2 border border-phosphor/25 p-4 sm:grid-cols-[2fr_1fr_1fr_auto]">
      <input name="url" type="url" required placeholder="https://… the job's page" className={field} />
      <input name="company" required placeholder="Company" className={field} />
      <input name="title" required placeholder="Role" className={field} />
      <div className="flex gap-2">
        <button
          disabled={busy}
          className="border border-phosphor/60 px-3 font-mono text-label font-bold tracking-label text-phosphor disabled:opacity-50"
        >
          {busy ? 'SAVING…' : 'SAVE'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="px-2 font-mono text-label text-dim">
          CANCEL
        </button>
      </div>
      {error && <p className="font-mono text-sm text-hud-red sm:col-span-4">{error}</p>}
    </form>
  );
}
