'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useMemo, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import { applyLane, applyUrl, type Via } from '@/lib/apply/lane';
import { scoreColor, type MatchedJob } from './types';

// SPLIT: your best jobs cut in two. Left, the ones RADAR's extension can submit on its own (fire them).
// Right, the ones only you can do (Indeed, LinkedIn, Workday, a careers site): open, apply, tick DONE.

const VIAS: (Via | 'ALL')[] = ['ALL', 'INDEED', 'LINKEDIN', 'WORKDAY', 'BOARD', 'SITE'];
const BTN =
  'shrink-0 border px-3 py-1.5 font-mono text-[10px] font-bold tracking-[0.25em] transition-all disabled:cursor-wait disabled:opacity-40';

function Row({ m, i, children }: { m: MatchedJob; i: number; children: React.ReactNode }) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0, transition: { delay: Math.min(i, 12) * 0.03 } }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
      className="group flex items-center gap-3 border-b border-phosphor/10 px-4 py-3 last:border-b-0 hover:bg-phosphor/[0.04]"
    >
      <span
        className="w-11 shrink-0 font-mono text-lg font-extrabold tabular-nums"
        style={{ color: scoreColor(m.score), textShadow: '0 0 12px currentColor' }}
      >
        {m.score}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">{m.job.title}</span>
        <span className="block truncate font-mono text-[11px] text-dim">
          {m.job.company.name}
          {m.job.location ? ' · ' + m.job.location : ''}
        </span>
      </span>
      {children}
    </motion.li>
  );
}

export function SplitBoard({
  jobs,
  bar,
  onHack,
  onDone,
  onSkip,
}: {
  /** Open jobs (Vault + Discovery); only those at or over the bar are shown. */
  jobs: MatchedJob[];
  bar: number;
  /** ↯ HACK: undefined while the extension is not installed. */
  onHack?: (id: string) => void;
  onDone: (id: string) => void;
  onSkip: (id: string) => void;
}) {
  const [via, setVia] = useState<Via | 'ALL'>('ALL');
  const [fired, setFired] = useState<string[]>([]);

  const { auto, you } = useMemo(() => {
    const auto: MatchedJob[] = [];
    const you: (MatchedJob & { via: Via })[] = [];
    for (const m of [...jobs].filter((m) => m.score >= bar).sort((a, b) => b.score - a.score)) {
      const l = applyLane(m.job);
      if (l.lane === 'auto') auto.push(m);
      else you.push({ ...m, via: l.via });
    }
    return { auto, you };
  }, [jobs, bar]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: you.length };
    for (const m of you) c[m.via] = (c[m.via] || 0) + 1;
    return c;
  }, [you]);
  const yours = via === 'ALL' ? you : you.filter((m) => m.via === via);

  const fire = (id: string) => {
    if (!onHack) return;
    setFired((f) => [...f, id]);
    onHack(id);
  };
  // Two at a time: more tabs filling at once starve each other (and you review each before it sends).
  const nextTwo = auto.filter((m) => !fired.includes(m.id)).slice(0, 2);

  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <HudPanel
        label={
          <span className="flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-phosphor opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-phosphor" />
            </span>
            AUTO://RADAR APPLIES
          </span>
        }
        status={auto.length + ' READY'}
        bodyClassName="p-0"
      >
        <div className="flex items-center justify-between gap-3 border-b border-phosphor/15 px-4 py-3">
          <p className="text-[12px] text-dim">
            {onHack ? 'The extension fills and submits these by itself.' : 'Install the RADAR extension to fire these.'}
          </p>
          <button
            type="button"
            disabled={!onHack || !nextTwo.length}
            onClick={() => nextTwo.forEach((m) => fire(m.id))}
            className={
              BTN +
              ' border-phosphor bg-phosphor/15 text-phosphor shadow-[0_0_18px_rgb(var(--glow)/0.35)] hover:bg-phosphor hover:text-black'
            }
          >
            ↯ FIRE NEXT 2
          </button>
        </div>
        {auto.length ? (
          <ul className="max-h-[70dvh] overflow-y-auto">
            <AnimatePresence initial={false}>
              {auto.map((m, i) => (
                <Row key={m.id} m={m} i={i}>
                  <button
                    type="button"
                    disabled={!onHack}
                    onClick={() => fire(m.id)}
                    className={
                      BTN +
                      (fired.includes(m.id)
                        ? ' border-phosphor/30 text-phosphor/50'
                        : ' border-phosphor/60 text-phosphor hover:bg-phosphor hover:text-black')
                    }
                  >
                    {fired.includes(m.id) ? 'FIRED' : '↯ HACK'}
                  </button>
                </Row>
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <p className="px-4 py-10 text-center font-mono text-[11px] tracking-[0.2em] text-dim">
            NOTHING AUTO-FILLABLE OVER {bar}% · THE NEXT SCAN BRINGS MORE
          </p>
        )}
      </HudPanel>

      <HudPanel label="YOU://YOUR MOVE" status={you.length + ' WAITING'} tone="warn" bodyClassName="p-0">
        <div className="flex flex-wrap gap-1.5 border-b border-phosphor/15 px-4 py-3">
          {VIAS.filter((v) => counts[v]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={via === v}
              onClick={() => setVia(v)}
              className={
                'relative px-2.5 py-1 font-mono text-[10px] font-bold tracking-[0.2em] transition-colors ' +
                (via === v ? 'text-black' : 'text-amber-300/80 hover:text-amber-200')
              }
            >
              {via === v && (
                <motion.span
                  layoutId="split-via"
                  className="absolute inset-0 bg-amber-300"
                  transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                />
              )}
              <span className="relative">
                {v} {counts[v]}
              </span>
            </button>
          ))}
        </div>
        {yours.length ? (
          <ul className="max-h-[70dvh] overflow-y-auto">
            <AnimatePresence initial={false}>
              {yours.map((m, i) => (
                <Row key={m.id} m={m} i={i}>
                  <span className="hidden font-mono text-[9px] tracking-[0.2em] text-amber-300/60 sm:block">
                    {m.via}
                  </span>
                  {/* Workday: you are signed in, so RADAR walks its steps; it stops at anything only you can answer. */}
                  {m.via === 'WORKDAY' && onHack && (
                    <button
                      type="button"
                      onClick={() => fire(m.id)}
                      className={BTN + ' border-phosphor/60 text-phosphor hover:bg-phosphor hover:text-black'}
                    >
                      {fired.includes(m.id) ? 'FIRED' : '↯ HACK'}
                    </button>
                  )}
                  <a
                    href={applyUrl(m.job)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={BTN + ' border-amber-300/60 text-amber-300 hover:bg-amber-300 hover:text-black'}
                  >
                    OPEN ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => onDone(m.id)}
                    title="I applied: log it in C2 · OPS"
                    className={BTN + ' border-phosphor/40 text-phosphor hover:bg-phosphor hover:text-black'}
                  >
                    DONE
                  </button>
                  <button
                    type="button"
                    onClick={() => onSkip(m.id)}
                    title="Not for me: dismiss"
                    aria-label="Skip"
                    className={BTN + ' border-white/15 px-2 text-dim hover:border-red-400 hover:text-red-400'}
                  >
                    ✕
                  </button>
                </Row>
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <p className="px-4 py-10 text-center font-mono text-[11px] tracking-[0.2em] text-dim">ALL CLEAR</p>
        )}
      </HudPanel>
    </div>
  );
}
