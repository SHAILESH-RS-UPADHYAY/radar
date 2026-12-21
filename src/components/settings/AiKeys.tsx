'use client';

import { useCallback, useEffect, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';

type Provider = 'gemini' | 'anthropic';
interface State {
  available: boolean;
  keys?: { provider: Provider; last4: string; created_at: string }[];
}
const LABEL: Record<Provider, string> = { gemini: 'GEMINI', anthropic: 'ANTHROPIC' };
const HELP: Record<Provider, string> = {
  gemini: 'Needed for AI on the free plan. Free from aistudio.google.com → Get API key.',
  anthropic: 'Optional. Used when Gemini is busy.',
};
const button =
  'border px-4 py-2.5 font-mono text-[11px] font-bold tracking-[0.2em] transition-colors disabled:cursor-not-allowed disabled:opacity-40';
const box =
  'w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none';

/** CONFIG://14 — your own AI keys: checked once, stored sealed, shown by their last 4 characters only. */
export function AiKeys({ onNotice }: { onNotice: (n: Notice) => void }) {
  const api = useApi();
  const [state, setState] = useState<State | null>(null);
  const [draft, setDraft] = useState<Record<Provider, string>>({ gemini: '', anthropic: '' });
  const [busy, setBusy] = useState<Provider | null>(null);

  const load = useCallback(async () => {
    const r = await api('/api/settings/ai-keys');
    if (r.ok) setState(await r.json());
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);
  if (!state?.available) return null;

  const call = async (provider: Provider, method: 'PUT' | 'DELETE') => {
    setBusy(provider);
    try {
      const r = await api(
        '/api/settings/ai-keys' + (method === 'DELETE' ? '?provider=' + provider : ''),
        method === 'PUT'
          ? {
              method,
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ provider, key: draft[provider] }),
            }
          : { method },
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
      setDraft((x) => ({ ...x, [provider]: '' }));
      onNotice({
        tone: 'ok',
        text: method === 'PUT' ? `${LABEL[provider]} key checked and saved.` : `${LABEL[provider]} key deleted.`,
      });
      await load();
    } catch (err) {
      onNotice({ tone: 'alert', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const saved = (p: Provider) => state.keys?.find((k) => k.provider === p);
  return (
    <HudPanel
      id="ai-keys"
      label="CONFIG://14 · AI KEYS"
      status={saved('gemini') ? 'GEMINI SET' : 'NO KEY'}
      tone={saved('gemini') ? 'ok' : 'warn'}
      className="scroll-mt-24"
    >
      <p className="-mt-1 mb-5 text-sm leading-relaxed text-dim">
        RADAR&apos;s AI (form answers, OVERCLOCK, coach notes) runs on your own key. Each key is checked with one free
        call, stored encrypted, and never shown again: only its last 4 characters.
      </p>
      <div className="space-y-5">
        {(['gemini', 'anthropic'] as Provider[]).map((p) => (
          <div key={p}>
            <label className="mb-1 block font-mono text-[10px] tracking-[0.25em] text-dim" htmlFor={'key-' + p}>
              {LABEL[p]} · {HELP[p]}
            </label>
            {saved(p) && <p className="mb-2 font-mono text-xs text-phosphor">Saved: ••••{saved(p)!.last4}</p>}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id={'key-' + p}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={draft[p]}
                onChange={(e) => setDraft((x) => ({ ...x, [p]: e.target.value }))}
                placeholder={saved(p) ? 'Paste a new key to replace it' : 'Paste your key'}
                className={box}
              />
              <button
                type="button"
                disabled={!!busy || draft[p].trim().length < 20}
                onClick={() => call(p, 'PUT')}
                className={button + ' shrink-0 border-phosphor bg-phosphor text-black hover:bg-phosphor-hi'}
              >
                {busy === p ? 'CHECKING…' : 'CHECK AND SAVE'}
              </button>
              {saved(p) && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => call(p, 'DELETE')}
                  className={button + ' shrink-0 border-hud-red/60 text-hud-red hover:bg-hud-red/10'}
                >
                  DELETE
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </HudPanel>
  );
}
