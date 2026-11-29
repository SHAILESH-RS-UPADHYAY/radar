'use client';

import { motion } from 'framer-motion';

export type Route = 'auto' | 'you';

const MODES: { key: Route; label: string; hint: string }[] = [
  { key: 'auto', label: '◉ GHOST MODE', hint: 'RADAR applies by itself' },
  { key: 'you', label: '✋ MANUAL OVERRIDE', hint: 'Indeed · LinkedIn · Workday · sites: yours' },
];

/** Which pile a list shows: the jobs RADAR's extension submits on its own, or the ones that need you. */
export function RouteSwitch({
  value,
  onChange,
  counts,
}: {
  value: Route;
  onChange: (r: Route) => void;
  counts: Record<Route, number>;
}) {
  return (
    <div
      role="tablist"
      aria-label="Who applies"
      className="mb-6 grid grid-cols-2 border border-phosphor/25 bg-black/60 p-1"
    >
      {MODES.map((m) => {
        const on = value === m.key;
        const amber = m.key === 'you';
        return (
          <button
            key={m.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(m.key)}
            className="relative px-3 py-2.5 text-left"
          >
            {on && (
              <motion.span
                layoutId="route-switch"
                className={
                  'absolute inset-0 border ' +
                  (amber
                    ? 'border-hud-amber/70 bg-hud-amber/10 shadow-[0_0_22px_rgba(250,204,21,0.18)]'
                    : 'border-phosphor/70 bg-phosphor/10 shadow-[0_0_22px_rgb(var(--glow)/0.25)]')
                }
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
              />
            )}
            <span className="relative flex items-baseline justify-between gap-3">
              <span
                className={
                  'font-mono text-[11px] font-bold tracking-[0.25em] ' +
                  (on ? (amber ? 'text-hud-amber' : 'text-phosphor') : 'text-ink/60')
                }
              >
                {m.label}
              </span>
              <span
                className={
                  'font-mono text-lg font-extrabold tabular-nums ' +
                  (on ? (amber ? 'text-hud-amber' : 'text-phosphor') : 'text-white/40')
                }
              >
                {counts[m.key]}
              </span>
            </span>
            <span className="relative hidden text-[11px] text-dim sm:block">{m.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
