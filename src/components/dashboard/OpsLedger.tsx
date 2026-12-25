'use client';

import { MotionConfig, motion } from 'framer-motion';
import { HudPanel } from '@/components/hud/Hud';
import { CountUp } from '@/components/hud/CountUp';
import { opsLedger, type MatchedJob } from './types';

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const TOP_SOURCES = 8;

/** OPS://LEDGER — every application at a glance: how many, how recent, how far, how sent, and from where. */
export function OpsLedger({ applied }: { applied: MatchedJob[] }) {
  const l = opsLedger(applied);
  const cells: [string, number, string][] = [
    ['TOTAL APPLIED', l.total, 'Every application RADAR knows about, all time'],
    ['TODAY', l.today, 'Sent today, by your calendar'],
    ['LAST 7 DAYS', l.week, 'Sent in the last seven days'],
    ['HEARD BACK', l.heardBack, 'Any answer: screening, interview, offer or a rejection'],
    ['INTERVIEWS', l.interviews, 'Reached an interview or further'],
    ['OFFERS', l.offers, 'Offers received'],
  ];
  const top = l.sources.slice(0, TOP_SOURCES);
  const rest = l.sources.slice(TOP_SOURCES);
  return (
    <MotionConfig reducedMotion="user">
      <HudPanel
        label="OPS://LEDGER"
        status={`${pct(l.heardBack, l.total)}% HEARD BACK`}
        tone="info"
        className="mb-6"
        bodyClassName="p-0"
      >
        <dl className="grid grid-cols-3 gap-px bg-phosphor/10 sm:grid-cols-6">
          {cells.map(([label, n, hint], i) => (
            <motion.div
              key={label}
              title={hint}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05, duration: 0.3 }}
              className="bg-black/80 px-4 py-3"
            >
              <dt className="font-mono text-label tracking-label text-dim">{label}</dt>
              <dd>
                <CountUp
                  value={n}
                  className={'font-mono text-2xl font-bold ' + (i === 0 ? 'text-phosphor' : 'text-white')}
                />
              </dd>
            </motion.div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-phosphor/10 px-4 py-3 font-mono text-label tracking-label">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-dim">HOW</span>
            <span
              title="You applied to a job RADAR found: ↯ HACK, ZERO-DAY, or marked applied by hand"
              className="border border-phosphor/30 px-2 py-1 text-phosphor"
            >
              ◆ ON RADAR JOBS <b>{l.onRadar}</b>
            </span>
            <span
              title="RADAR read a thank-you-for-applying mail in your Gmail for a job it had not found itself"
              className="border border-hud-cyan/30 px-2 py-1 text-hud-cyan"
            >
              ✉ CAUGHT IN GMAIL <b>{l.fromGmail}</b>
            </span>
            {l.byHand > 0 && (
              <span
                title="You added it here or it is in the outreach log"
                className="border border-white/15 px-2 py-1 text-ink-soft"
              >
                ✎ ADDED BY HAND <b>{l.byHand}</b>
              </span>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-dim">SOURCE</span>
            {top.map(([name, n]) => (
              <span
                key={name}
                title={`${n} of ${l.total} applications came from ${name}`}
                className="relative overflow-hidden border border-white/15 px-2 py-1 text-ink-soft"
              >
                {name} <b className="text-white">{n}</b>
                <motion.span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 h-px bg-phosphor shadow-[0_0_6px_var(--color-phosphor)]"
                  initial={{ width: 0 }}
                  animate={{ width: pct(n, l.total) + '%' }}
                  transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                />
              </span>
            ))}
            {rest.length > 0 && (
              <span
                title={rest.map(([name, n]) => `${name} ${n}`).join(' · ')}
                className="border border-white/10 px-2 py-1 text-dim"
              >
                +{rest.length} MORE
              </span>
            )}
          </p>
        </div>
      </HudPanel>
    </MotionConfig>
  );
}
