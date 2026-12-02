'use client';

import { motion } from 'framer-motion';
import { HudPanel } from '@/components/hud/Hud';

export type Route = 'auto' | 'you' | 'all';

const MODES: { key: Route; label: string; hint: string; tone: 'ok' | 'warn' | 'dim' }[] = [
  { key: 'auto', label: 'GHOST MODE', hint: 'RADAR applies by itself', tone: 'ok' },
  { key: 'you', label: 'MANUAL OVERRIDE', hint: 'Indeed · LinkedIn · Workday · sites', tone: 'warn' },
  { key: 'all', label: 'FULL SPECTRUM', hint: 'every job, both piles', tone: 'dim' },
];

const TONE = {
  ok: { text: 'text-phosphor', bar: 'bg-phosphor shadow-[0_0_10px_var(--color-phosphor)]', fill: 'bg-phosphor/[0.08]' },
  warn: {
    text: 'text-hud-amber',
    bar: 'bg-hud-amber shadow-[0_0_10px_rgba(250,204,21,0.6)]',
    fill: 'bg-hud-amber/[0.07]',
  },
  dim: { text: 'text-white', bar: 'bg-white/70', fill: 'bg-white/[0.05]' },
};

/** Sidebar control: which pile a list shows. GHOST MODE (what RADAR's extension submits alone) opens first. */
export function RouteSwitch({
  value,
  onChange,
  counts,
}: {
  value: Route;
  onChange: (r: Route) => void;
  counts: { auto: number; you: number };
}) {
  const n: Record<Route, number> = { ...counts, all: counts.auto + counts.you };
  return (
    <HudPanel label="ROUTING" status={n.auto + ' ON AUTOPILOT'} bodyClassName="p-0">
      <div role="tablist" aria-label="Who applies" className="grid grid-cols-3 lg:grid-cols-1">
        {MODES.map((m) => {
          const on = value === m.key;
          const t = TONE[m.tone];
          return (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onChange(m.key)}
              className="relative flex flex-col gap-0.5 border-phosphor/10 px-4 py-3.5 text-left transition-transform active:scale-[0.98] max-lg:justify-between max-lg:border-r max-lg:last:border-r-0 max-sm:px-2.5 lg:flex-row lg:items-center lg:justify-between lg:border-b lg:last:border-b-0"
            >
              {on && (
                <motion.span
                  layoutId="route-switch"
                  className={'absolute inset-0 ' + t.fill}
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                >
                  <span className={'absolute inset-y-0 left-0 hidden w-0.5 lg:block ' + t.bar} />
                </motion.span>
              )}
              <span className="relative">
                <span className="flex items-center gap-2">
                  {m.key === 'auto' && (
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-phosphor opacity-60" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-phosphor" />
                    </span>
                  )}
                  <span
                    className={
                      'block font-mono text-[11px] font-bold tracking-[0.25em] max-sm:tracking-[0.04em]! ' +
                      (on ? t.text : 'text-ink/70')
                    }
                  >
                    {m.label}
                  </span>
                </span>
                <span className="hidden text-[11px] text-dim lg:block">{m.hint}</span>
              </span>
              <span
                className={'relative font-mono text-xl font-extrabold tabular-nums ' + (on ? t.text : 'text-white/60')}
              >
                {n[m.key]}
              </span>
            </button>
          );
        })}
      </div>
    </HudPanel>
  );
}
