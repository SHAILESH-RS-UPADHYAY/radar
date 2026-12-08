'use client';

import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

const LIVE = [
  "PICKS TODAY'S JOBS",
  'FILLS THEM IN BACKGROUND TABS',
  'RUNS PRE-FLIGHT',
  'SENDS AFTER 5 s · FREEZE ANY TIME',
];
const DRY = ["PICKS TODAY'S JOBS", 'FILLS THEM IN BACKGROUND TABS', 'RUNS PRE-FLIGHT', 'STOPS BEFORE SUBMIT'];

/** ZERO-DAY's mode at a glance: a pulsing DRY RUN / LIVE FIRE badge and the run's four steps, lit one after another. */
export function ModeBanner({ dryRun }: { dryRun: boolean }) {
  const reduce = useReducedMotion();
  const steps = dryRun ? DRY : LIVE;
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setAt((i) => (i + 1) % steps.length), 1800);
    return () => clearInterval(t);
  }, [reduce, steps.length]);
  // Full class names, so Tailwind sees them.
  const badge = dryRun ? 'border-hud-amber/60 text-hud-amber' : 'border-hud-red/60 text-hud-red';
  const dot = dryRun ? 'bg-hud-amber' : 'bg-hud-red';
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3" aria-label={dryRun ? 'Dry run mode' : 'Live fire mode'}>
      <span
        className={
          'inline-flex items-center gap-2 border px-3 py-1.5 font-mono text-[11px] font-bold tracking-[0.25em] ' + badge
        }
      >
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {!reduce && (
            <span className={'absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ' + dot} />
          )}
          <span className={'relative inline-flex h-2 w-2 rounded-full ' + dot} />
        </span>
        {dryRun ? 'DRY RUN' : 'LIVE FIRE'}
      </span>
      <ol className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tracking-[0.18em]">
        {steps.map((step, i) => {
          const on = reduce || i === at;
          return (
            <li key={step} className="flex items-center gap-1.5">
              <span
                className={
                  'relative border px-2 py-1 transition-colors duration-300 ' +
                  (on ? 'border-phosphor/60 text-phosphor' : 'border-phosphor/15 text-dim')
                }
              >
                <span className="text-phosphor/50">{String(i + 1).padStart(2, '0')}</span> {step}
                {!reduce && i === at && (
                  <motion.span
                    layoutId="zero-day-step"
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-px h-px bg-phosphor shadow-[0_0_8px_var(--color-phosphor)]"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
              </span>
              {i < steps.length - 1 && (
                <span aria-hidden="true" className="text-phosphor/40">
                  ›
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
