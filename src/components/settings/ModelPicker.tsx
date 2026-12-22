'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { RadarDial } from '@/components/brand/RadarDial';
import { Modal } from '@/components/hud/Modal';
import { keyName, PROVIDERS, type SavedKey } from '@/lib/ai/providers';
import { useApi } from '@/lib/hooks/use-api';

const row =
  'flex w-full items-center gap-3 border px-3 py-2.5 text-left tracking-normal transition-colors focus-visible:border-phosphor hover:border-phosphor/60 hover:bg-phosphor/[0.06] ';

/**
 * The model a saved key writes with: RADAR's choice, one from the provider's own list, or a name you type. `k` stays
 * set while the dialog closes.
 */
export function ModelPicker({
  k,
  open,
  onPick,
  onClose,
}: {
  k: SavedKey | null;
  open: boolean;
  onPick: (model: string | null) => void;
  onClose: () => void;
}) {
  if (!k) return null;
  // On the page's body: inside a panel with a blurred backdrop, "fixed" means fixed to the panel.
  return createPortal(
    <Modal open={open} onClose={onClose} label={'MODEL · ' + keyName(k).toUpperCase()}>
      <Models k={k} onPick={onPick} />
    </Modal>,
    document.body,
  );
}

function Models({ k, onPick }: { k: SavedKey; onPick: (model: string | null) => void }) {
  const api = useApi();
  const [typed, setTyped] = useState('');
  const [list, setList] = useState<{ models?: string[]; error?: string } | null>(null);
  useEffect(() => {
    let on = true;
    api('/api/settings/ai-keys/models?id=' + k.id)
      .then(async (r) => ({ ok: r.ok, ...(await r.json()) }))
      .catch(() => ({ ok: false }))
      .then((d) => on && setList(d.ok ? { models: d.models } : { error: d.error || 'The list did not load.' }));
    return () => {
      on = false;
    };
  }, [api, k.id]);

  const name = keyName(k);
  const q = typed.trim();
  const found = (list?.models ?? []).filter((m) => m.toLowerCase().includes(q.toLowerCase()));
  // A name that is not in the list can still be right: a provider does not always list everything it serves.
  const ownName = q && !found.includes(q) ? q : '';
  const first = found[0] ?? ownName;
  /** Up and down walk through the list; Enter in the box takes the first one. */
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    if (e.key === 'Enter' && at.tagName === 'INPUT' && q) {
      e.preventDefault();
      return onPick(first);
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('input, button')];
    const next = stops[stops.indexOf(at) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  return (
    <div onKeyDown={keys} className="space-y-4">
      <input
        data-autofocus
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="Search, or type a model name"
        aria-label="Search, or type a model name"
        autoComplete="off"
        spellCheck={false}
        maxLength={120}
        className="w-full border border-phosphor/30 bg-black/60 px-3.5 py-3 font-mono text-sm text-phosphor placeholder:text-dim focus:border-phosphor focus:outline-none"
      />
      <ul className="space-y-1.5">
        {k.provider !== 'custom' && !q && (
          <li>
            <button
              type="button"
              onClick={() => onPick(null)}
              aria-current={!k.model}
              className={row + (k.model ? 'border-phosphor/15' : 'border-phosphor bg-phosphor/10')}
            >
              <RadarDial className="h-7 w-7" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white">Let RADAR choose</span>
                <span className="block truncate font-mono text-[11px] text-dim">
                  {PROVIDERS[k.provider].model}
                  {k.provider === 'gemini' && ', or another free one when it is busy'}
                </span>
              </span>
            </button>
          </li>
        )}
        {found.map((m) => (
          <li key={m} className="[contain-intrinsic-size:auto_44px] [content-visibility:auto]">
            <button
              type="button"
              onClick={() => onPick(m)}
              aria-current={m === k.model}
              className={row + (m === k.model ? 'border-phosphor bg-phosphor/10' : 'border-phosphor/10')}
            >
              <span className="min-w-0 flex-1 truncate font-mono text-xs tracking-normal text-ink">{m}</span>
              {/:free$|^openrouter\/free$/.test(m) && (
                <span className="shrink-0 font-mono text-[9px] tracking-[0.15em] text-phosphor">FREE</span>
              )}
            </button>
          </li>
        ))}
        {ownName && (
          <li>
            <button type="button" onClick={() => onPick(ownName)} className={row + 'border-dashed border-phosphor/30'}>
              <span className="min-w-0 flex-1 truncate text-sm text-ink">
                Use <span className="font-mono text-xs text-phosphor">{ownName}</span> as typed
              </span>
            </button>
          </li>
        )}
      </ul>
      <p role="status" className="flex items-center gap-3 text-xs leading-relaxed text-dim">
        {!list ? (
          <>
            <RadarDial className="h-6 w-6" /> Asking {name} for its models…
          </>
        ) : list.error ? (
          <span>
            <span className="text-hud-amber">{list.error}</span> You can still type a model name above.
          </span>
        ) : !q && !list.models?.length ? (
          `${name} did not list any models. Type the name of one above.`
        ) : null}
      </p>
    </div>
  );
}
