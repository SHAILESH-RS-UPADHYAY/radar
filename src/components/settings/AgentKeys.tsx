'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { timeAgo } from '@/components/dashboard/types';
import { CopyButton } from '@/components/hud/CopyButton';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { button, danger, field, label, solid } from '@/components/outreach/shared';
import { useApi } from '@/lib/hooks/use-api';

interface AgentKey {
  id: string;
  name: string;
  last4: string;
  created_at: string;
  last_used_at: string | null;
}

/** CONFIG://17: the keys an agent uses to read and write your outreach log. */
export function AgentKeys({ onNotice }: { onNotice: (n: Notice) => void }) {
  const api = useApi();
  const [keys, setKeys] = useState<AgentKey[] | null>(null);
  const [missing, setMissing] = useState(false);
  const off = missing && !keys?.length;
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState(false);

  const send = useCallback(
    async (method: string, body?: object) => {
      const res = await api('/api/settings/agent-keys', {
        method,
        ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `That did not work (error ${res.status}). Try again.`);
      return d;
    },
    [api],
  );
  const load = useCallback(
    () =>
      send('GET').then(
        (d) => {
          setKeys(d.keys ?? []);
          setMissing(!d.available);
        },
        () => setMissing(true),
      ),
    [send],
  );
  useEffect(() => void load(), [load]);

  const change = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (err) {
      onNotice({ tone: 'alert', text: (err as Error).message });
    }
    setBusy(false);
  };
  const create = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get('name')).trim();
    void change(async () => {
      const { key } = await send('POST', { name });
      setMade({ name, key });
      form.reset();
    });
  };

  return (
    <HudPanel
      id="agent-keys"
      label="CONFIG://17 · AGENT KEYS"
      status={off ? 'NOT READY' : keys?.length ? `${keys.length} ACTIVE` : 'NONE'}
      tone={!off && keys?.length ? 'ok' : 'idle'}
      className="min-w-0 scroll-mt-24 xl:col-span-2"
    >
      <p className="-mt-1 max-w-3xl text-sm leading-relaxed text-dim">
        A key lets an agent check and fill your outreach log without a browser. It opens nothing else in RADAR.{' '}
        <Link href="/outreach/agent-guide" className="text-phosphor underline underline-offset-4 hover:text-white">
          Read the agent guide
        </Link>
      </p>
      {/* Outside the rest: a list that fails to load must not take a key away that is shown once. */}
      {made && (
        <div role="status" className="mt-5 border border-hud-amber/50 bg-hud-amber/[0.06] p-4">
          <p className="text-sm text-ink">
            Copy the key for {made.name} now. RADAR keeps only a fingerprint and cannot show it again.
          </p>
          <code className="mt-3 block font-mono text-sm break-all text-phosphor select-all">{made.key}</code>
          <div className="mt-3 flex items-center gap-3">
            <CopyButton value={made.key} label="COPY KEY" />
            <button type="button" onClick={() => setMade(null)} className={button}>
              I HAVE IT
            </button>
          </div>
        </div>
      )}
      {off ? (
        <p className="mt-5 text-sm text-hud-amber">Agent keys are not available yet. Reload this page later.</p>
      ) : (
        <>
          <form onSubmit={create} className="mt-5 flex max-w-xl flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 basis-56">
              <span className={label + ' mb-1 block'}>NAME</span>
              <input
                name="name"
                required
                maxLength={60}
                autoComplete="off"
                placeholder="laptop agent"
                className={field}
              />
            </label>
            <button type="submit" disabled={busy} className={solid + ' md:min-h-10'}>
              CREATE KEY
            </button>
          </form>
          {!!keys?.length && (
            <ul className="mt-5 divide-y divide-phosphor/15 border-y border-phosphor/15">
              {keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <p className="min-w-0 flex-1 basis-48">
                    <span className="block truncate text-sm font-semibold text-white">
                      {k.name} <span className="font-mono text-xs font-normal text-dim">••••{k.last4}</span>
                    </span>
                    <span className="block text-sm text-dim">
                      Created {timeAgo(k.created_at)},{' '}
                      {k.last_used_at ? 'last used ' + timeAgo(k.last_used_at) : 'not used yet'}
                    </span>
                  </p>
                  {asking === k.id ? (
                    <div role="group" aria-label={`Revoke ${k.name}?`} className="flex flex-wrap items-center gap-3">
                      <span className="text-sm text-ink">It stops working at once.</span>
                      <button type="button" autoFocus onClick={() => setAsking('')} className={button}>
                        KEEP
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void change(async () => {
                            await send('DELETE', { id: k.id });
                            onNotice({ tone: 'ok', text: `${k.name} is revoked.` });
                          })
                        }
                        className={danger}
                      >
                        REVOKE
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAsking(k.id)}
                      aria-label={'Revoke ' + k.name}
                      className={danger}
                    >
                      REVOKE
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </HudPanel>
  );
}
