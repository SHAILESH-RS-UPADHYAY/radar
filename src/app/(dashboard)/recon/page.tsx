'use client';

// RECON://INBOX (internal name scout: the flag, the tables and /api/scout keep it): what your saved searches found.
// Y = yes (tailors and readies it for HACK), N = no, L = later, J / K = move. One card at a time on a phone, the
// whole list on a wide screen.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { HudPanel } from '@/components/hud/Hud';
import { useApi } from '@/lib/hooks/use-api';

interface Item {
  id: string;
  status: string;
  coverage: number;
  flags: string[];
  match_id: string;
  saved_searches: { name: string } | null;
  match_scores: {
    score: number;
    missing_skills: string[] | null;
    jobs: { title: string; location: string | null; employer: string | null; companies: { name: string } | null };
  };
}
interface Search {
  id: string;
  name: string;
  terms: string[];
  places: string[];
  min_score: number;
}
const btn =
  'border px-3 py-2 font-mono text-[11px] font-bold tracking-[0.15em] transition-colors disabled:cursor-wait disabled:opacity-40';
const WARN: Record<string, string> = {
  ghost: 'GHOST? listed over 30 days',
  repost: 'REPOST: same role came back',
};

export default function ReconInbox() {
  const api = useApi();
  const [items, setItems] = useState<Item[] | null>(null);
  const [searches, setSearches] = useState<Search[]>([]);
  const [off, setOff] = useState(false);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [form, setForm] = useState({ name: '', terms: '', places: '', min: '70' });

  const load = useCallback(async () => {
    const [a, b] = await Promise.all(
      [api('/api/scout/inbox'), api('/api/scout/searches')].map((p) => p.catch(() => null)),
    );
    const inbox = a?.ok ? await a.json() : { available: false };
    if (!inbox.available) return setOff(true);
    setItems(inbox.items || []);
    if (b?.ok) setSearches((await b.json()).searches || []);
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  const decide = useCallback(
    async (item: Item, status: 'yes' | 'no' | 'later') => {
      setBusy(item.id);
      setNote(status === 'yes' ? 'Tailoring your resume and cover letter…' : '');
      const r = await api('/api/scout/inbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status }),
      }).catch(() => null);
      const out = r?.ok ? await r.json() : null;
      setBusy(null);
      if (!out) return setNote('Could not save that. Try again.');
      if (status === 'yes')
        setNote(
          out.ready
            ? `Ready to apply: ${item.match_scores.jobs.title} is in the Vault. Open it there and press ↯ HACK.`
            : `Saved your Yes. Tailoring did not finish (${out.error || 'try again'}): run it from OVERCLOCK.`,
        );
      setItems((list) =>
        (list || []).flatMap((i) => (i.id !== item.id ? [i] : status === 'later' ? [{ ...i, status }] : [])),
      );
    },
    [api],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (busy || !items?.length || (e.target as HTMLElement)?.closest('input, textarea')) return;
      const item = items[Math.min(at, items.length - 1)];
      const k = e.key.toLowerCase();
      if (k === 'y') void decide(item, 'yes');
      else if (k === 'n') void decide(item, 'no');
      else if (k === 'l') void decide(item, 'later');
      else if (k === 'j') setAt((i) => Math.min(i + 1, items.length - 1));
      else if (k === 'k') setAt((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [items, at, busy, decide]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const split = (s: string) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    const r = await api('/api/scout/searches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: form.name,
        terms: split(form.terms),
        places: split(form.places),
        minScore: Number(form.min) || 0,
      }),
    }).catch(() => null);
    const out = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) return setNote(out.error || 'Could not save the search.');
    setForm({ name: '', terms: '', places: '', min: form.min });
    setNote('Saved. Recon runs it on its next pass.');
    await load();
  };
  const remove = async (id: string) => {
    await api('/api/scout/searches?id=' + id, { method: 'DELETE' }).catch(() => null);
    await load();
  };

  if (off)
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 font-mono text-sm text-dim">
        Recon is not switched on for this account.{' '}
        <Link href="/dashboard" className="text-phosphor underline">
          Back to the dashboard
        </Link>
      </main>
    );

  const input =
    'w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none';
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <Link href="/dashboard" className="font-mono text-[11px] tracking-[0.2em] text-phosphor/70 hover:text-phosphor">
        ← DASHBOARD
      </Link>
      <h1 className="text-2xl font-bold text-white">Recon inbox</h1>
      <p className="-mt-3 text-sm text-dim">
        Jobs your saved searches found since the last run. Y yes, N no, L later, J and K to move.
      </p>
      {note && (
        <p role="status" className="border border-phosphor/30 px-3 py-2 font-mono text-xs text-phosphor">
          {note}
        </p>
      )}

      <HudPanel label="RECON://INBOX" status={`${items?.length ?? 0} WAITING`}>
        {!items ? (
          <p className="font-mono text-xs text-dim">Loading…</p>
        ) : !items.length ? (
          <p className="font-mono text-xs text-dim">Nothing waiting. Recon adds jobs here on each run.</p>
        ) : (
          <ul className="space-y-3">
            {items.map((item, i) => {
              const job = item.match_scores.jobs;
              return (
                <li
                  key={item.id}
                  onClick={() => setAt(i)}
                  className={`border p-3 ${i === at ? 'border-phosphor/70' : 'border-phosphor/15'}`}
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-bold text-white [overflow-wrap:anywhere]">{job.title}</span>
                    <span className="text-sm text-dim">{job.employer || job.companies?.name}</span>
                    {item.status === 'later' && <span className="font-mono text-[10px] text-hud-amber">LATER</span>}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-dim">
                    {job.location || 'location not given'} · match {item.match_scores.score} · your resume covers{' '}
                    {item.coverage}% of its asks · {item.saved_searches?.name || 'saved search'}
                  </p>
                  {!!item.match_scores.missing_skills?.length && (
                    <p className="mt-1 text-xs text-dim [overflow-wrap:anywhere]">
                      Missing: {item.match_scores.missing_skills.slice(0, 6).join(', ')}
                    </p>
                  )}
                  {item.flags.map((f) => (
                    <span
                      key={f}
                      className="mr-2 mt-2 inline-block border border-hud-amber/50 px-2 py-0.5 font-mono text-[10px] text-hud-amber"
                    >
                      {WARN[f] || f}
                    </span>
                  ))}
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:flex">
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'yes')}
                      className={`${btn} border-phosphor bg-phosphor/15 text-phosphor`}
                    >
                      YES
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'no')}
                      className={`${btn} border-hud-red/60 text-hud-red`}
                    >
                      NO
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'later')}
                      className={`${btn} border-phosphor/30 text-dim`}
                    >
                      LATER
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </HudPanel>

      <HudPanel label="RECON://SEARCHES" status={`${searches.length} SAVED`}>
        <ul className="mb-4 space-y-2">
          {searches.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 border border-phosphor/15 px-3 py-2">
              <div className="min-w-0 font-mono text-xs">
                <p className="text-phosphor">{s.name}</p>
                <p className="text-dim [overflow-wrap:anywhere]">
                  {s.terms.join(', ') || 'any title'} · {s.places.join(', ') || 'anywhere'} · match {s.min_score}+
                </p>
              </div>
              <button onClick={() => remove(s.id)} className={`${btn} shrink-0 border-hud-red/50 text-hud-red`}>
                REMOVE
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-2">
          <input
            required
            aria-label="Search name"
            placeholder="Name, e.g. AI roles in Bangalore"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={input}
          />
          <input
            aria-label="Title words"
            placeholder="Title words, comma separated"
            value={form.terms}
            onChange={(e) => setForm({ ...form, terms: e.target.value })}
            className={input}
          />
          <input
            aria-label="Places"
            placeholder="Places, e.g. Bangalore, remote"
            value={form.places}
            onChange={(e) => setForm({ ...form, places: e.target.value })}
            className={input}
          />
          <input
            aria-label="Lowest match score"
            inputMode="numeric"
            placeholder="Lowest match score"
            value={form.min}
            onChange={(e) => setForm({ ...form, min: e.target.value })}
            className={input}
          />
          <button className={`${btn} border-phosphor bg-phosphor/15 text-phosphor sm:col-span-2`}>SAVE SEARCH</button>
        </form>
      </HudPanel>
    </main>
  );
}
