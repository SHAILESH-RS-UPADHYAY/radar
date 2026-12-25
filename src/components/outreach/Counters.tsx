import { HudPanel } from '@/components/hud/Hud';
import type { Stats } from './shared';

const KINDS = [
  ['dm', 'DMs'],
  ['mail', 'Mails'],
  ['linkedin_apply', 'LinkedIn applies'],
  ['yc_apply', 'YC applies'],
  ['careers_apply', 'Careers applies'],
] as const;
const cell = 'py-1.5 pl-2 text-right tabular-nums ';

/** Today, this week and in all, by kind, with the replies and what is due. */
export function Counters({ stats }: { stats: Stats }) {
  const row = (name: string, c: { today: number; week: number; total: number }, all = false) => (
    <tr key={name} className={all ? 'border-t border-phosphor/20 font-bold text-white' : 'text-phosphor'}>
      <th
        scope="row"
        className={'py-1.5 text-left font-sans font-normal whitespace-nowrap ' + (all ? 'text-white' : 'text-ink-soft')}
      >
        {name}
      </th>
      {[c.today, c.week, c.total].map((n, i) => (
        <td key={i} className={cell + (n ? '' : 'text-dim')}>
          {n}
        </td>
      ))}
    </tr>
  );
  return (
    <HudPanel label="OUTREACH://COUNT" bodyClassName="px-inset py-4">
      <table className="w-full font-mono text-sm">
        <thead className="text-label tracking-label text-dim">
          <tr>
            <th className="pb-1.5 text-left font-normal">
              <span className="sr-only">Kind</span>
            </th>
            {['TODAY', 'THIS WEEK', 'TOTAL'].map((h) => (
              <th key={h} scope="col" className="pb-1.5 pl-2 text-right font-normal whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {KINDS.map(([k, name]) => row(name, stats.byKind[k]))}
          {row('Everything', stats, true)}
        </tbody>
      </table>
      <dl className="mt-4 grid grid-cols-2 gap-3 font-mono">
        {(
          [
            ['REPLIES', stats.replies, 'text-hud-cyan'],
            ['FOLLOW-UPS DUE', stats.due, 'text-hud-amber'],
          ] as const
        ).map(([name, n, tone]) => (
          <div key={name} className="border border-phosphor/20 bg-black/70 px-3 py-2">
            <dt className="text-label tracking-label text-dim">{name}</dt>
            <dd className={'text-2xl font-bold tabular-nums ' + (n ? tone : 'text-dim')}>{n}</dd>
          </div>
        ))}
      </dl>
    </HudPanel>
  );
}
