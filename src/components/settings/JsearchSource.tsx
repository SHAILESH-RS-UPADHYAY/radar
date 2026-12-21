'use client';

import { useCallback, useEffect, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';

interface State {
  available: boolean;
  keySet?: boolean;
  enabled?: boolean;
  settings?: { terms: string[]; places: string[]; posted: string };
  searches?: number;
  caps?: { user: number; total: number };
  used?: { mine: number; everyone: number };
}

const POSTED: [string, string][] = [
  ['today', 'TODAY'],
  ['3days', '3 DAYS'],
  ['week', 'WEEK'],
  ['month', 'MONTH'],
];
const button =
  'border px-4 py-2.5 font-mono text-[11px] font-bold tracking-[0.2em] transition-colors disabled:cursor-not-allowed disabled:opacity-40';
const box =
  'custom-scrollbar w-full resize-y border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs leading-relaxed text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none';
const lines = (text: string) =>
  text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-phosphor/15 bg-black/50 px-3 py-2">
      <p className="font-mono text-lg font-bold leading-none text-phosphor">{value}</p>
      <p className="mt-1 font-mono text-[9px] tracking-[0.25em] text-dim">{label}</p>
    </div>
  );
}

/** CONFIG://13 — JSearch: your search terms and places, and today's share of the request budget. */
export function JsearchSource({ onNotice }: { onNotice: (n: Notice) => void }) {
  const api = useApi();
  const [state, setState] = useState<State | null>(null);
  const [terms, setTerms] = useState('');
  const [places, setPlaces] = useState('');
  const [posted, setPosted] = useState('week');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api('/api/sources/jsearch');
    if (!r.ok) return;
    const d: State = await r.json();
    setState(d);
    if (d.settings) {
      setTerms(d.settings.terms.join('\n'));
      setPlaces(d.settings.places.join(', '));
      setPosted(d.settings.posted);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  // Hidden until the feature is switched on for this server and its tables exist.
  if (!state?.available) return null;

  const save = async (enabled: boolean) => {
    setBusy(true);
    try {
      const r = await api('/api/sources/jsearch', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled, settings: { terms: lines(terms), places: lines(places), posted } }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
      onNotice({ tone: 'ok', text: enabled ? 'JSearch is on. It runs once a day.' : 'JSearch is off for you.' });
      await load();
    } catch (err) {
      onNotice({ tone: 'alert', text: 'Not saved: ' + (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const caps = state.caps ?? { user: 0, total: 0 };
  const used = state.used ?? { mine: 0, everyone: 0 };
  return (
    <HudPanel
      id="jsearch"
      label="CONFIG://13 · JSEARCH"
      status={!state.keySet ? 'NO KEY' : state.enabled ? 'ON' : 'OFF'}
      tone={!state.keySet ? 'warn' : state.enabled ? 'ok' : 'idle'}
      className="scroll-mt-24"
    >
      <p className="-mt-1 mb-5 text-sm leading-relaxed text-dim">
        JSearch reads the postings Google for Jobs lists. RADAR runs your searches once a day, a few at a time, and
        picks up where it stopped the day before. Each job keeps the link to the employer&apos;s own page when the
        posting has one.
      </p>
      {!state.keySet && (
        <p className="mb-4 font-mono text-xs text-hud-amber">
          The server has no JSearch key yet, so nothing runs. Your settings are saved all the same.
        </p>
      )}

      <div className="mb-5 grid grid-cols-3 gap-2">
        <Stat label="YOUR REQUESTS TODAY" value={`${used.mine} / ${caps.user}`} />
        <Stat label="EVERYONE TODAY" value={`${used.everyone} / ${caps.total}`} />
        <Stat label="SEARCHES IN YOUR LIST" value={String(state.searches ?? 0)} />
      </div>

      <label className="mb-1 block font-mono text-[10px] tracking-[0.25em] text-dim" htmlFor="jsearch-terms">
        SEARCH TERMS · one per line
      </label>
      <textarea
        id="jsearch-terms"
        value={terms}
        onChange={(e) => setTerms(e.target.value)}
        rows={6}
        spellCheck={false}
        className={box}
      />
      <label className="mb-1 mt-4 block font-mono text-[10px] tracking-[0.25em] text-dim" htmlFor="jsearch-places">
        PLACES · comma separated (Remote = remote in India, Worldwide = remote anywhere)
      </label>
      <input
        id="jsearch-places"
        value={places}
        onChange={(e) => setPlaces(e.target.value)}
        spellCheck={false}
        className={box}
      />
      <fieldset className="mt-4">
        <legend className="mb-1 font-mono text-[10px] tracking-[0.25em] text-dim">POSTED WITHIN</legend>
        <div className="flex flex-wrap gap-2">
          {POSTED.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={posted === value}
              onClick={() => setPosted(value)}
              className={
                button +
                (posted === value
                  ? ' border-phosphor bg-phosphor/15 text-phosphor'
                  : ' border-phosphor/25 text-dim hover:text-phosphor')
              }
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => save(true)}
          className={button + ' border-phosphor bg-phosphor text-black hover:bg-phosphor-hi'}
        >
          {busy ? 'SAVING…' : state.enabled ? 'SAVE' : 'SAVE AND SWITCH ON'}
        </button>
        {state.enabled && (
          <button
            type="button"
            disabled={busy}
            onClick={() => save(false)}
            className={button + ' border-phosphor/40 text-phosphor hover:bg-phosphor/10'}
          >
            SWITCH OFF
          </button>
        )}
      </div>
    </HudPanel>
  );
}
