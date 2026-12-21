'use client';

// ASSIST (phone, or any browser without the extension): RADAR's answers for one job's application form, each with
// COPY, and a link to the form. You paste and press the employer's Submit yourself; nothing is sent from here.
import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { HudPanel } from '@/components/hud/Hud';
import { useApi } from '@/lib/hooks/use-api';

interface Field {
  name: string;
  label: string;
  type: string;
  required: boolean;
  value: string | string[];
  by: string;
  note?: string;
}
interface Prepared {
  formUrl?: string | null;
  applyUrl?: string;
  fields?: Field[];
  coverLetter?: string;
  error?: string;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
      className="shrink-0 border border-phosphor/50 px-3 py-2 font-mono text-[11px] font-bold tracking-[0.15em] text-phosphor hover:bg-phosphor/10"
    >
      {done ? 'COPIED' : 'COPY'}
    </button>
  );
}

export default function Assist({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const api = useApi();
  const [p, setP] = useState<Prepared | null>(null);
  const [origin, setOrigin] = useState('');
  const load = useCallback(async () => {
    const r = await api('/api/apply/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: id, draft: false }),
    }).catch(() => null);
    const out = r ? await r.json().catch(() => ({})) : {};
    setP(r?.ok ? out : { error: out.error || 'Could not read this job’s form.' });
  }, [api, id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
    setOrigin(location.origin);
  }, [load]);

  const fields = (p?.fields || []).filter((f) => f.type !== 'file');
  const text = (f: Field) => [].concat(f.value as never).join(', ');
  const bookmarklet = `javascript:location.href='${origin}/share?url='+encodeURIComponent(location.href)`;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <Link href="/dashboard" className="font-mono text-[11px] tracking-[0.2em] text-phosphor/70 hover:text-phosphor">
        ← DASHBOARD
      </Link>
      <h1 className="text-2xl font-bold text-white">Assist</h1>
      <p className="-mt-3 text-sm text-dim">
        Your answers for this form. Copy each into the employer&apos;s form, read them, and press its Submit yourself.
      </p>
      {(p?.formUrl || p?.applyUrl) && (
        <a
          href={p.formUrl || p.applyUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-block border border-phosphor bg-phosphor/15 px-4 py-2 font-mono text-xs font-bold tracking-[0.15em] text-phosphor"
        >
          OPEN THE FORM ↗
        </a>
      )}
      <HudPanel label="ASSIST://ANSWERS" status={p ? `${fields.length} FIELDS` : 'READING'}>
        {!p ? (
          <p className="font-mono text-xs text-dim">Reading the form…</p>
        ) : p.error ? (
          <p className="font-mono text-xs text-hud-red">! {p.error}</p>
        ) : (
          <ul className="divide-y divide-phosphor/10">
            {fields.map((f) => (
              <li key={f.name + f.label} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-white/70 [overflow-wrap:anywhere]">
                    {f.label}
                    {f.required && <span className="text-hud-red"> *</span>}
                  </p>
                  {text(f) ? (
                    <p className="mt-1 whitespace-pre-wrap font-mono text-xs text-phosphor [overflow-wrap:anywhere]">
                      {text(f)}
                    </p>
                  ) : (
                    <p className="mt-1 font-mono text-[11px] text-hud-amber">yours to answer</p>
                  )}
                </div>
                {text(f) && <CopyButton text={text(f)} />}
              </li>
            ))}
            {p.coverLetter && (
              <li className="flex items-start gap-3 py-3">
                <p className="min-w-0 flex-1 whitespace-pre-wrap text-xs text-phosphor [overflow-wrap:anywhere]">
                  {p.coverLetter}
                </p>
                <CopyButton text={p.coverLetter} />
              </li>
            )}
          </ul>
        )}
      </HudPanel>
      <HudPanel label="ASSIST://BOOKMARKLET">
        <p className="mb-3 text-xs leading-relaxed text-dim">
          Save this as a bookmark. On a job page, open the bookmark and RADAR shows this view for that job.
        </p>
        <div className="flex items-start gap-3">
          <code className="min-w-0 flex-1 border border-phosphor/15 p-2 text-[10px] text-phosphor/80 [overflow-wrap:anywhere]">
            {bookmarklet}
          </code>
          <CopyButton text={bookmarklet} />
        </div>
      </HudPanel>
    </main>
  );
}
