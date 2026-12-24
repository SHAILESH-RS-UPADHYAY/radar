'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HudPanel } from '@/components/hud/Hud';
import { useApi } from '@/lib/hooks/use-api';

interface Source {
  provider: string;
  name: string;
  boards: number;
  active: number;
  reads: number;
  failed: number;
  jobs_found: number;
  last_ok: string | null;
  last_failed: string | null;
  last_error: string | null;
}

interface Waiting {
  name: string;
  source: string;
  failed: number;
  until: string;
}
interface Fresh {
  bar: number;
  total: number;
  sources: { name: string; day: number; near: number; before: number }[];
}

const DAY = 24 * 60 * 60 * 1000;
const inHours = (iso: string) => {
  const h = Math.ceil((Date.parse(iso) - Date.now()) / 3_600_000);
  return h <= 1 ? 'within the hour' : 'in ' + h + 'h';
};
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const h = Math.round((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? 'now' : h < 48 ? h + 'h ago' : Math.round(h / 24) + 'd ago';
};
/** Red: most reads fail, or an active source has not read well in two days. Amber: some reads fail. */
function health(s: Source): 'ok' | 'warn' | 'bad' | 'idle' {
  if (!s.active) return 'idle';
  if ((s.reads && s.failed / s.reads > 0.5) || !s.last_ok || Date.now() - Date.parse(s.last_ok) > 2 * DAY) return 'bad';
  return s.failed ? 'warn' : 'ok';
}
const DOT = { ok: 'bg-phosphor', warn: 'bg-hud-amber', bad: 'bg-hud-red', idle: 'bg-phosphor/25' };

export default function SourceHealth() {
  const api = useApi();
  const [state, setState] = useState<{
    ready?: boolean;
    sources?: Source[];
    waiting?: Waiting[];
    fresh?: Fresh | null;
    error?: string;
  } | null>(null);
  useEffect(() => {
    api('/api/admin/sources')
      .then(async (r) => setState(r.ok ? await r.json() : { error: r.status === 404 ? 'Not found' : 'Could not load' }))
      .catch(() => setState({ error: 'Could not load' }));
  }, [api]);

  const rows = [...(state?.sources || [])].sort(
    (a, b) => ['bad', 'warn', 'ok', 'idle'].indexOf(health(a)) - ['bad', 'warn', 'ok', 'idle'].indexOf(health(b)),
  );
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 font-mono text-phosphor sm:px-6">
      <Link href="/dashboard" className="text-label tracking-label text-phosphor-mid hover:text-phosphor">
        ← DASHBOARD
      </Link>
      <h1 className="mt-4 text-2xl font-bold text-white">Source health</h1>
      <p className="mt-1 text-sm text-dim">Reads, failures and jobs found per source over the last 7 days.</p>
      <HudPanel label="ADMIN://SOURCES" className="mt-6" bodyClassName="p-0">
        {!state && <p className="p-5 text-sm text-phosphor-mid">Loading…</p>}
        {state?.error && <p className="p-5 text-sm text-hud-red">{state.error}</p>}
        {state?.ready === false && (
          <p className="p-5 text-sm text-hud-amber">Apply migration 037 to see source health.</p>
        )}
        {!!rows.length && (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="text-label tracking-label text-phosphor-mid">
                <tr className="border-b border-phosphor/20">
                  <th className="px-4 py-3">SOURCE</th>
                  <th className="px-3 py-3 text-right">BOARDS</th>
                  <th className="px-3 py-3 text-right">READS</th>
                  <th className="px-3 py-3 text-right">FAILED</th>
                  <th className="px-3 py-3 text-right">JOBS</th>
                  <th className="px-3 py-3">LAST OK</th>
                  <th className="px-4 py-3">LAST ERROR</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.provider} className="border-b border-phosphor/10 align-top">
                    <td className="px-4 py-2.5 text-white">
                      <span className={'mr-2 inline-block h-2 w-2 ' + DOT[health(s)]} aria-label={health(s)} />
                      {s.name}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {s.active}
                      <span className="text-phosphor-mid">/{s.boards}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{s.reads}</td>
                    <td className={'px-3 py-2.5 text-right tabular-nums ' + (s.failed ? 'text-hud-red' : '')}>
                      {s.failed}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{s.jobs_found}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{ago(s.last_ok)}</td>
                    <td className="max-w-[280px] px-4 py-2.5 break-words text-dim">
                      {s.last_error ? ago(s.last_failed) + ' · ' + s.last_error : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </HudPanel>

      {state?.fresh && (
        <HudPanel label="ADMIN://NEW MATCHES" className="mt-6" bodyClassName="p-0">
          <p className="px-4 pt-4 text-sm text-dim">
            Your new matches at {state.fresh.bar}% or more, by source: {state.fresh.total} in the last 24 hours.
          </p>
          {state.fresh.sources.length ? (
            <div className="custom-scrollbar overflow-x-auto">
              <table className="mt-2 w-full min-w-[520px] text-left text-xs">
                <thead className="text-label tracking-label text-phosphor-mid">
                  <tr className="border-b border-phosphor/20">
                    <th className="px-4 py-3">SOURCE</th>
                    <th className="px-3 py-3 text-right">LAST 24 H</th>
                    <th className="px-3 py-3 text-right">EUROPE / GULF</th>
                    <th className="px-4 py-3 text-right">DAY BEFORE</th>
                  </tr>
                </thead>
                <tbody>
                  {state.fresh.sources.map((s) => (
                    <tr key={s.name} className="border-b border-phosphor/10">
                      <td className="px-4 py-2.5 text-white">{s.name}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.day}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.near}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{s.before}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="p-4 text-sm text-phosphor-mid">None in the last two days.</p>
          )}
        </HudPanel>
      )}

      {!!state?.waiting?.length && (
        <HudPanel label="ADMIN://WAITING" className="mt-6" bodyClassName="p-0">
          <p className="px-4 pt-4 text-sm text-dim">
            Boards whose last three reads or more failed. Each waits 12, 24 or 48 hours before its next read.
          </p>
          <div className="custom-scrollbar overflow-x-auto">
            <table className="mt-2 w-full min-w-[520px] text-left text-xs">
              <thead className="text-label tracking-label text-phosphor-mid">
                <tr className="border-b border-phosphor/20">
                  <th className="px-4 py-3">BOARD</th>
                  <th className="px-3 py-3">SOURCE</th>
                  <th className="px-3 py-3 text-right">FAILED IN A ROW</th>
                  <th className="px-4 py-3">READ AGAIN</th>
                </tr>
              </thead>
              <tbody>
                {state.waiting.map((w) => (
                  <tr key={w.source + w.name} className="border-b border-phosphor/10">
                    <td className="px-4 py-2.5 text-white">{w.name}</td>
                    <td className="px-3 py-2.5">{w.source}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-hud-red">{w.failed}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{inHours(w.until)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </HudPanel>
      )}
    </main>
  );
}
