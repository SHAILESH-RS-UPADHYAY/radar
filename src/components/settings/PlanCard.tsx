'use client';

import { useCallback, useEffect, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';

interface Usage {
  available: boolean;
  plan?: 'free' | 'overclock' | 'admin';
  limits?: Record<string, number | null>;
  left?: Record<string, number | null>;
}
const METERS: [string, string][] = [
  ['fill', 'FORM FILLS TODAY'],
  ['ai', 'AI CALLS TODAY'],
  ['scout', 'SCOUT RUNS TODAY'],
];

/** CONFIG://00 — your plan, what is left today, and the button that asks for Overclock. */
export function PlanCard({ onNotice }: { onNotice: (n: Notice) => void }) {
  const api = useApi();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [asked, setAsked] = useState(false);
  const load = useCallback(async () => {
    const r = await api('/api/usage').catch(() => null);
    if (r?.ok) setUsage(await r.json());
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);
  if (!usage?.available || !usage.plan) return null;

  const ask = async () => {
    const r = await api('/api/plan', { method: 'POST' }).catch(() => null);
    if (r?.ok) {
      setAsked(true);
      onNotice({ tone: 'ok', text: 'Asked for Overclock. You will see it here once it is switched on.' });
    } else onNotice({ tone: 'alert', text: 'Could not send the request. Try again later.' });
  };

  return (
    <HudPanel id="plan" label="CONFIG://00 · PLAN" status={usage.plan.toUpperCase()} className="scroll-mt-24">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {METERS.map(([key, label]) => {
          const limit = usage.limits?.[key] ?? null;
          const left = usage.left?.[key] ?? null;
          const used = limit == null || left == null ? 0 : limit - left;
          return (
            <div key={key} className="border border-phosphor/15 bg-black/50 px-3 py-2">
              <p className="font-mono text-lg font-bold leading-none text-phosphor">
                {limit == null ? 'NO LIMIT' : `${used} / ${limit}`}
              </p>
              <p className="mt-1 font-mono text-[9px] tracking-[0.25em] text-dim">{label}</p>
              {limit != null && (
                <div className="mt-2 h-1 bg-phosphor/10" aria-hidden>
                  <div className="h-1 bg-phosphor" style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {usage.plan === 'free' && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={asked}
            onClick={ask}
            className="border border-phosphor bg-phosphor px-4 py-2.5 font-mono text-[11px] font-bold tracking-[0.2em] text-black hover:bg-phosphor-hi disabled:opacity-40"
          >
            {asked ? 'REQUEST SENT' : 'REQUEST OVERCLOCK'}
          </button>
          <p className="text-xs text-dim">More fills and AI calls a day, and OVERCLOCK resume tailoring.</p>
        </div>
      )}
    </HudPanel>
  );
}
