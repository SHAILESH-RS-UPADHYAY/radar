'use client';

import {
  ANY_SOURCE,
  platformOf,
  PLATFORMS,
  sourceCounts,
  SOURCES,
  type Platform,
  type Source,
  type SourcePick,
} from '@/lib/apply/origin';
import { StatusLight } from '@/components/hud/Hud';
import { STAGE_META, timeAgo, type MatchedJob } from './types';

const CHIP: Record<Source, string> = { radar: 'VIA RADAR', gmail: 'FROM GMAIL', manual: 'MANUAL' };
const HINT: Record<Source, string> = {
  radar: 'Sent or marked applied in RADAR',
  gmail: 'Read from your inbox: you applied outside RADAR',
  manual: 'Added by hand here or in the outreach log',
};
const TONE: Record<Source, string> = {
  radar: 'border-phosphor/40 text-phosphor',
  gmail: 'border-hud-cyan/40 text-hud-cyan',
  manual: 'border-white/20 text-ink-soft',
};
const PLATFORM: Record<Platform, string> = {
  linkedin: 'LinkedIn',
  yc: 'YC',
  careers: 'Careers page',
  indeed: 'Indeed',
  naukri: 'Naukri',
  other: 'Other',
};

/** Where C2 · OPS's applications came from, as filters with counts. Nothing before migration 053. */
export function OpsSources({
  applied,
  pick,
  onPick,
}: {
  applied: MatchedJob[];
  pick: SourcePick;
  onPick: (pick: SourcePick) => void;
}) {
  if (!applied.some((m) => m.source)) return null;
  const n = sourceCounts(applied, pick);
  const chips: [Source | null, string, number, string][] = [
    [null, 'ALL', n.all, 'Every application'],
    ...SOURCES.map((s): [Source, string, number, string] => [s, CHIP[s], n.source[s], HINT[s]]),
  ];
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      <div role="group" aria-label="Applications by source" className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
        {chips.map(([source, label, count, hint]) => (
          <button
            key={label}
            type="button"
            aria-pressed={pick.source === source}
            title={hint}
            onClick={() => onPick({ ...pick, source })}
            className={
              'flex min-h-10 items-center justify-between gap-3 border px-3 font-mono text-label font-bold tracking-label transition-colors ' +
              (pick.source === source
                ? 'border-phosphor bg-phosphor/[0.12] text-phosphor'
                : 'border-phosphor/20 bg-black/60 text-dim hover:border-phosphor/45 hover:text-white')
            }
          >
            {label} <span className="tabular-nums">{count}</span>
          </button>
        ))}
      </div>
      <select
        aria-label="Applications by platform"
        value={pick.platform ?? ''}
        onChange={(e) => onPick({ ...pick, platform: (e.target.value || ANY_SOURCE.platform) as Platform | null })}
        className="min-h-10 w-full border border-phosphor/20 bg-black px-2 font-mono text-label tracking-label text-phosphor-low focus:border-phosphor/60 focus:outline-none sm:ml-auto sm:w-auto"
      >
        <option value="">Any platform</option>
        {PLATFORMS.map((p) => (
          <option key={p} value={p}>
            {PLATFORM[p]} ({n.platform[p]})
          </option>
        ))}
      </select>
    </div>
  );
}

/** "RADAR + GMAIL": who knew of this application, the first one first. */
export function SourceBadge({ match }: { match: MatchedJob }) {
  if (!match.source) return null;
  return (
    <p
      title={'Where RADAR knows this application from: ' + HINT[match.source].toLowerCase()}
      className={
        'mt-2 inline-block border px-1.5 py-0.5 font-mono text-label font-bold tracking-label ' + TONE[match.source]
      }
    >
      {[match.source, ...(match.other_sources ?? [])].join(' + ').toUpperCase()}
    </p>
  );
}

/** An application only the outreach log holds: read here, changed there. */
export function OutreachCard({ match }: { match: MatchedJob }) {
  const { job } = match;
  const stage = match.stage || 'applied';
  return (
    <article className="border border-phosphor/20 bg-black/75 p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="truncate border border-hud-cyan/40 bg-hud-cyan/10 px-2 py-0.5 font-mono text-label font-bold tracking-label text-hud-cyan">
          {job.company.name.toUpperCase()}
        </span>
        <StatusLight tone={STAGE_META[stage].tone} pulse={false}>
          {STAGE_META[stage].label}
        </StatusLight>
      </div>
      <p className="mt-3 text-sm font-bold leading-snug text-white">{job.title || 'Role not noted'}</p>
      <p className="mt-1.5 font-mono text-label leading-relaxed text-dim">
        applied {timeAgo(match.applied_at)} · {PLATFORM[platformOf(match)]} · from your outreach log
      </p>
      <SourceBadge match={match} />
      {match.notes && (
        <p className="mt-2 line-clamp-3 whitespace-pre-line font-mono text-label leading-relaxed text-dim">
          {match.notes}
        </p>
      )}
      {job.apply_url && (
        <p className="mt-4 text-right">
          <a
            href={job.apply_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block border border-hud-cyan/40 px-2.5 py-1.5 font-mono text-label font-bold tracking-label text-hud-cyan transition-colors hover:bg-hud-cyan/10"
          >
            OPEN ↗
          </a>
        </p>
      )}
    </article>
  );
}
