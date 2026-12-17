'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useApi } from '@/lib/hooks/use-api';
import type { TailoredView } from '@/lib/autopilot/overclock';
import { CopyButton } from '@/components/hud/CopyButton';

/** Resume section title: mono label with a hairline rule running to the edge. */
function Heading({ children }: { children: string }) {
  return (
    <div className="mb-3 mt-8 flex items-center gap-3 first:mt-0">
      <p className="shrink-0 font-mono text-[10px] font-bold tracking-[0.35em] text-phosphor">{children}</p>
      <span className="h-px flex-1 bg-gradient-to-r from-phosphor/30 to-transparent" />
    </div>
  );
}

/** Side card: a header strip with an index and title, an optional action on the right. */
function Panel({
  n,
  title,
  amber = false,
  action,
  children,
}: {
  n: string;
  title: string;
  amber?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const border = amber ? 'border-hud-amber/25' : 'border-phosphor/15';
  return (
    <section className={`border bg-black/50 ${border}`}>
      <header className={`flex min-h-10 items-center justify-between gap-3 border-b px-4 py-2 ${border}`}>
        <p className={`font-mono text-[10px] font-bold tracking-[0.3em] ${amber ? 'text-hud-amber' : 'text-phosphor'}`}>
          <span className="opacity-40">{n + ' //'}</span> {title}
        </p>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Resume text with its **bold** runs. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('**').map((t, i) =>
        i % 2 ? (
          <strong key={i} className="font-semibold text-white">
            {t}
          </strong>
        ) : (
          t
        ),
      )}
    </>
  );
}

type Swap = NonNullable<TailoredView['edits']>[number];

/** One word swap: the line as it now reads, the old words struck through just before the new ones. */
function SwapLine({ e }: { e: Swap }) {
  // A swap never touches bold text, so each side holds whole ** pairs.
  const before = e.text.slice(0, e.at).replaceAll('**', '');
  const after = e.text.slice(e.at + e.to.length).replaceAll('**', '');
  const near = 64; // characters of context either side
  return (
    <li>
      <p className="font-mono text-[10px] uppercase tracking-wider text-dim">{e.where}</p>
      <p className="mt-1 text-pretty text-[13px] leading-relaxed text-ink/75">
        {before.length > near ? '…' + before.slice(-near) : before}
        <del className="text-hud-red/80 decoration-hud-red/70">{e.from}</del>{' '}
        <ins className="bg-phosphor/15 px-0.5 font-semibold text-phosphor no-underline">{e.to}</ins>
        {after.length > near ? after.slice(0, near) + '…' : after}
      </p>
    </li>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((b, j) => (
        <li key={j} className="relative pl-4 text-pretty text-ink/85">
          <span className="absolute left-0 top-[0.6em] size-1 bg-phosphor/60" />
          <Rich text={b} />
        </li>
      ))}
    </ul>
  );
}

/** Review of one tailored resume: the document, what changed, what is still missing, and the cover note. */
export function TailorPreview({ id }: { id: string }) {
  const api = useApi();
  const [view, setView] = useState<TailoredView | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/api/overclock/' + id)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
        if (!cancelled) setView(d);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [api, id]);

  if (error) return <p className="font-mono text-sm text-hud-red">{error}</p>;
  if (!view) return <div className="h-64 animate-pulse bg-phosphor/[0.04]" aria-busy="true" />;
  const r = view.resume;
  const pct = view.ats?.pct ?? 0;
  let n = 0;
  const idx = () => String(++n).padStart(2, '0');

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <article className="border border-phosphor/15 bg-black/60 text-[13.5px] leading-relaxed text-ink/90">
        <header className="border-b border-phosphor/15 bg-phosphor/[0.03] px-6 py-5">
          <h2 className="text-2xl font-bold tracking-tight text-white">{r.name}</h2>
          {r.headline && <p className="mt-1 text-sm text-phosphor/80">{r.headline}</p>}
          {r.contact.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5">
              {r.contact.map((c) => (
                <li
                  key={c}
                  className="border border-phosphor/15 bg-black/40 px-2 py-0.5 font-mono text-[10.5px] text-dim break-all"
                >
                  {c}
                </li>
              ))}
            </ul>
          )}
        </header>

        <div className="px-6 py-6">
          {r.summary && (
            <>
              <Heading>SUMMARY</Heading>
              <p className="text-pretty">
                <Rich text={r.summary} />
              </p>
            </>
          )}
          {r.skills.length > 0 && (
            <>
              <Heading>SKILLS</Heading>
              <dl className="grid gap-x-4 gap-y-2.5 sm:grid-cols-[7rem_minmax(0,1fr)]">
                {r.skills.map((g) => (
                  <div key={g.group} className="contents">
                    <dt className="pt-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-white/80">
                      {g.group}
                    </dt>
                    <dd className="flex flex-wrap gap-1">
                      {g.items.map((s) => (
                        <span key={s} className="border border-phosphor/10 bg-phosphor/[0.04] px-1.5 py-px text-[12px]">
                          {s}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {r.experience.length > 0 && (
            <>
              <Heading>EXPERIENCE</Heading>
              <div className="space-y-5 border-l border-phosphor/15 pl-5">
                {r.experience.map((e, i) => (
                  <div key={i} className="relative">
                    <span className="absolute -left-[23.5px] top-1.5 size-2 border border-phosphor bg-black" />
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="font-semibold text-white">
                        {e.title}
                        {e.company && <span className="font-normal text-phosphor/80"> @ {e.company}</span>}
                      </p>
                      <span className="font-mono text-[10.5px] tabular-nums text-dim">{e.dates}</span>
                    </div>
                    <Bullets items={e.bullets} />
                  </div>
                ))}
              </div>
            </>
          )}
          {r.projects.length > 0 && (
            <>
              <Heading>PROJECTS</Heading>
              <div className="space-y-5">
                {r.projects.map((p, i) => (
                  <div key={i}>
                    <p className="font-semibold text-white">{p.name}</p>
                    {p.stack && <p className="font-mono text-[10.5px] text-dim">{p.stack}</p>}
                    <Bullets items={p.bullets} />
                  </div>
                ))}
              </div>
            </>
          )}
          {r.education.length > 0 && (
            <>
              <Heading>EDUCATION</Heading>
              <div className="space-y-2">
                {r.education.map((e, i) => (
                  <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <p>
                      <span className="font-semibold text-white">{e.degree}</span>
                      {e.school && <span className="text-dim"> · {e.school}</span>}
                    </p>
                    {e.dates && <span className="font-mono text-[10.5px] tabular-nums text-dim">{e.dates}</span>}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </article>

      <aside className="space-y-4">
        <a
          href={`/api/overclock/${view.id}/pdf`}
          className="btn-shine group flex items-stretch bg-phosphor text-black shadow-[0_0_28px_rgb(var(--glow)/0.35)] transition-shadow [clip-path:polygon(0_0,calc(100%-14px)_0,100%_14px,100%_100%,14px_100%,0_calc(100%-14px))] hover:shadow-[0_0_44px_rgb(var(--glow)/0.6)]"
        >
          <span className="grid w-14 place-items-center border-r border-black/20 bg-black/10 text-xl transition-transform group-hover:translate-y-0.5">
            ⤓
          </span>
          <span className="flex flex-1 flex-col justify-center px-4 py-3">
            <span className="font-mono text-sm font-black tracking-[0.3em]">DOWNLOAD PDF</span>
            <span className="font-mono text-[10px] tracking-[0.15em] opacity-60">
              ATS-SAFE · ONE PAGE · READY TO SEND
            </span>
          </span>
          <span className="grid w-10 place-items-center font-mono text-xs opacity-60 transition-transform group-hover:translate-x-1">
            ▶
          </span>
        </a>
        {view.ats && (
          <Panel n={idx()} title="ATS SCAN">
            <div className="flex items-end justify-between gap-3">
              <p className="font-mono text-4xl font-bold tabular-nums leading-none text-phosphor">
                {pct}
                <span className="text-lg text-phosphor/60">%</span>
              </p>
              <p className="text-right font-mono text-[10px] uppercase leading-snug tracking-wider text-dim">
                of the posting&apos;s
                <br />
                skills found
              </p>
            </div>
            <div className="mt-3 h-1 bg-phosphor/10">
              <div className="h-full bg-phosphor shadow-[0_0_8px_rgb(var(--glow)/0.6)]" style={{ width: pct + '%' }} />
            </div>
            {view.ats.missing.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1">
                <span className="font-mono text-[10px] text-dim">not in text:</span>
                {view.ats.missing.map((m) => (
                  <span key={m} className="border border-hud-amber/30 px-1.5 font-mono text-[10px] text-hud-amber">
                    {m}
                  </span>
                ))}
              </div>
            )}
          </Panel>
        )}
        {!!view.flagged?.length && (
          <Panel n={idx()} title="⚠ POSTING TRIED TO INSTRUCT THE AI" amber>
            <ul className="space-y-1 font-mono text-[11px] text-hud-amber">
              {view.flagged.map((f, i) => (
                <li key={i}>- {f}</li>
              ))}
            </ul>
          </Panel>
        )}
        {view.edits ? (
          <Panel n={idx()} title="WHAT CHANGED">
            {!view.edits.length && !view.moves?.length && (
              <p className="text-pretty text-[13px] leading-relaxed text-dim">
                RADAR found nothing to change, so your resume goes out as written.
              </p>
            )}
            {view.edits.length > 0 && (
              <ul className="space-y-3">
                {view.edits.map((e, i) => (
                  <SwapLine key={i} e={e} />
                ))}
              </ul>
            )}
            {!!view.moves?.length && (
              <ul className={`space-y-2 text-[13px] leading-relaxed text-ink/80 ${view.edits.length ? 'mt-4' : ''}`}>
                {view.moves.map((m, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-px font-mono text-xs font-bold text-phosphor">↑</span>
                    <span className="text-pretty">{m}</span>
                  </li>
                ))}
              </ul>
            )}
            {!!view.skipped?.length && (
              <details className="mt-4 border-t border-phosphor/10 pt-3">
                <summary className="cursor-pointer py-1 font-mono text-[10px] tracking-[0.25em] text-dim">
                  KEPT AS WRITTEN · {view.skipped.length}
                </summary>
                <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-dim">
                  {view.skipped.map((k, i) => (
                    <li key={i} className="text-pretty">
                      <span className="text-ink/70">
                        {k.from && <>&ldquo;{k.from}&rdquo; → </>}&ldquo;{k.to}&rdquo;
                      </span>
                      : {k.why}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p className="mt-4 font-mono text-[10px] leading-relaxed text-dim">
              It keeps your resume&apos;s sections, entries, numbers and line count.
            </p>
          </Panel>
        ) : (
          view.changes.length > 0 && (
            <Panel n={idx()} title="WHAT CHANGED">
              <ul className="space-y-2.5 text-[13px] leading-relaxed text-ink/80">
                {view.changes.map((c, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-px font-mono text-xs font-bold text-phosphor">+</span>
                    <span className="text-pretty">{c}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )
        )}
        {view.gaps.length > 0 && (
          <Panel n={idx()} title="STILL MISSING · NOT ADDED" amber>
            <ul className="space-y-3">
              {view.gaps.map((g, i) => (
                <li key={i} className="border-l-2 border-hud-amber/50 pl-3">
                  <p className="text-[13px] font-semibold text-hud-amber">{g.requirement}</p>
                  <p className="mt-0.5 text-pretty text-[12.5px] leading-relaxed text-dim">{g.advice}</p>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {view.cover_note && (
          <Panel n={idx()} title="COVER NOTE" action={<CopyButton value={view.cover_note} />}>
            <p className="text-pretty text-[13px] leading-relaxed text-ink/90">{view.cover_note}</p>
          </Panel>
        )}
        {view.cover_letter && (
          <Panel n={idx()} title="COVER LETTER" action={<CopyButton value={view.cover_letter} />}>
            <p className="whitespace-pre-line text-pretty text-[13px] leading-relaxed text-ink/90">
              {view.cover_letter}
            </p>
          </Panel>
        )}
      </aside>
    </div>
  );
}
