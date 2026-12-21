'use client';

import { useCallback, useEffect, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';

interface Answer {
  id: string;
  question: string;
  answer: string;
  field_type: string;
  times_used: number;
  source: string;
}

/** CONFIG://15 — what RADAR remembers from your NEEDS YOU answers, and a way to forget any of it. */
export function MyAnswers({ onNotice }: { onNotice: (n: Notice) => void }) {
  const api = useApi();
  const [state, setState] = useState<{ available: boolean; answers?: Answer[] } | null>(null);
  const [query, setQuery] = useState('');
  const load = useCallback(async () => {
    const r = await api('/api/settings/answers').catch(() => null);
    if (r?.ok) setState(await r.json());
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);
  if (!state?.available) return null;

  const forget = async (id: string) => {
    const r = await api('/api/settings/answers?id=' + id, { method: 'DELETE' }).catch(() => null);
    onNotice(r?.ok ? { tone: 'ok', text: 'Forgotten.' } : { tone: 'alert', text: 'Could not forget it. Try again.' });
    await load();
  };
  const q = query.trim().toLowerCase();
  const shown = (state.answers || []).filter(
    (a) => !q || a.question.toLowerCase().includes(q) || a.answer.toLowerCase().includes(q),
  );
  return (
    <HudPanel
      id="my-answers"
      label="CONFIG://15 · MY ANSWERS"
      status={`${state.answers?.length ?? 0} KEPT`}
      className="scroll-mt-24"
    >
      <p className="-mt-1 mb-4 text-sm leading-relaxed text-dim">
        Answers you gave under NEEDS YOU. A later form asking the same thing in other words gets yours: close matches
        fill by themselves (marked &quot;from memory&quot;), near ones wait for your OK. Pay and your own declarations
        are never kept.
      </p>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your answers"
        aria-label="Search your answers"
        className="mb-3 w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none"
      />
      <ul className="custom-scrollbar max-h-[420px] divide-y divide-phosphor/10 overflow-y-auto border border-phosphor/15">
        {!shown.length && <li className="px-3 py-3 text-xs text-dim">Nothing kept yet.</li>}
        {shown.map((a) => (
          <li key={a.id} className="flex items-start gap-3 px-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-white/70 [overflow-wrap:anywhere]">{a.question}</p>
              <p className="mt-1 font-mono text-xs text-phosphor [overflow-wrap:anywhere]">{a.answer}</p>
              <p className="mt-1 font-mono text-[9px] tracking-[0.2em] text-dim">
                {a.field_type.toUpperCase()} · USED {a.times_used}× {a.source === 'import' ? '· FROM YOUR KIT' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => forget(a.id)}
              className="shrink-0 border border-hud-red/50 px-2 py-1 font-mono text-[10px] tracking-[0.15em] text-hud-red hover:bg-hud-red/10"
            >
              FORGET
            </button>
          </li>
        ))}
      </ul>
    </HudPanel>
  );
}
