'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { HudPanel } from '@/components/hud/Hud';
import { PROVIDERS, type ProviderId } from '@/lib/ai/providers';
import { FLAG_LABEL, type Flag } from '@/lib/flags';
import { useApi } from '@/lib/hooks/use-api';

interface User {
  id: string;
  email: string | null;
  full_name: string | null;
  plan: string;
  plan_requested_at: string | null;
  flags: string[];
  today: Record<string, number>;
  /** The providers it has a key for. null: could not be read. */
  keys: string[] | null;
}
const PLANS = ['free', 'overclock', 'admin'];
// Product name where it differs from the key: the scout flag and usage show as Recon, the key stays beside it.
const named = (key: string) => FLAG_LABEL[key as Flag];
const chip =
  'border px-2 py-1 font-mono text-label font-bold tracking-label transition-colors disabled:cursor-not-allowed disabled:opacity-40';

export default function AdminUsers() {
  const api = useApi();
  const [state, setState] = useState<{ ready?: boolean; users?: User[]; flags?: string[]; error?: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api('/api/admin/users').catch(() => null);
    setState(r?.ok ? await r.json() : { error: r?.status === 404 ? 'Not found' : 'Could not load' });
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  const change = async (userId: string, patch: { plan?: string; flags?: string[] }) => {
    setBusy(userId);
    await api('/api/admin/users', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, ...patch }),
    }).catch(() => null);
    setBusy(null);
    await load();
  };

  const users = [...(state?.users || [])].sort((a, b) => Number(!!b.plan_requested_at) - Number(!!a.plan_requested_at));
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 font-mono text-phosphor sm:px-6">
      <Link href="/dashboard" className="text-label tracking-label text-phosphor-mid hover:text-phosphor">
        ← DASHBOARD
      </Link>
      <h1 className="mt-4 text-2xl font-bold text-white">Accounts</h1>
      <p className="mt-1 text-sm text-dim">
        Plans, Overclock requests, features switched on per account, saved AI keys, and today&apos;s use.
      </p>
      <HudPanel label="ADMIN://USERS" className="mt-6" bodyClassName="p-0">
        {!state && <p className="p-5 text-sm text-phosphor-mid">Loading…</p>}
        {state?.error && <p className="p-5 text-sm text-hud-red">{state.error}</p>}
        {state?.ready === false && <p className="p-5 text-sm text-hud-amber">Apply migrations 038 and 040 first.</p>}
        <ul>
          {users.map((u) => (
            <li key={u.id} className="border-b border-phosphor/10 px-4 py-4 last:border-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm text-white">
                  {u.full_name || u.email || u.id}
                  {u.full_name && u.email && <span className="ml-2 text-xs text-dim">{u.email}</span>}
                </p>
                {u.plan_requested_at && (
                  <span className="text-label tracking-label text-hud-amber">
                    ASKED FOR OVERCLOCK · {new Date(u.plan_requested_at).toLocaleDateString()}
                  </span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-label tracking-label text-dim">PLAN</span>
                {PLANS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={busy === u.id}
                    aria-pressed={u.plan === p}
                    onClick={() => change(u.id, { plan: p })}
                    className={
                      chip + (u.plan === p ? ' border-phosphor bg-phosphor/15' : ' border-phosphor/25 text-dim')
                    }
                  >
                    {p.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-label tracking-label text-dim">FEATURES</span>
                {(state?.flags || []).map((f) => {
                  const on = u.flags.includes(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      disabled={busy === u.id}
                      aria-pressed={on}
                      onClick={() => change(u.id, { flags: on ? u.flags.filter((x) => x !== f) : [...u.flags, f] })}
                      className={chip + (on ? ' border-hud-cyan text-hud-cyan' : ' border-phosphor/20 text-dim')}
                    >
                      {named(f) ?? f}
                      {named(f) && <span className="ml-1 text-label font-normal">{f}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-label text-dim">
                AI key:{' '}
                {!u.keys ? (
                  'could not be read'
                ) : u.keys.length ? (
                  <span className="text-phosphor">
                    yes · {u.keys.map((k) => PROVIDERS[k as ProviderId]?.name ?? 'own server').join(', ')}
                  </span>
                ) : (
                  <span className="text-hud-amber">none saved</span>
                )}
              </p>
              <p className="mt-2 text-label text-dim">
                Today:{' '}
                {Object.entries(u.today)
                  .map(([a, n]) => `${named(a)?.toLowerCase() ?? a} ${n}`)
                  .join(' · ') || 'nothing yet'}
              </p>
            </li>
          ))}
        </ul>
      </HudPanel>
    </main>
  );
}
