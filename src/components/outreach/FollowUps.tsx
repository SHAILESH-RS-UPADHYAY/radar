import { useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import { KIND_LABEL, type Entry } from '@/lib/outreach/entry';
import { aboutOf, button, daysLate, showDay, whoOf } from './shared';

export type DueAct = 'replied' | 'done' | 'snooze';
const ACTS: [DueAct, string, string][] = [
  ['replied', 'REPLIED', 'They answered: the status becomes replied and the date is cleared'],
  ['done', 'DONE', 'You followed up today: a follow-up is logged and the date is cleared'],
  ['snooze', '+3 DAYS', 'Ask again in three days'],
];

/** So many at first: the log under them stays near on a phone. */
const FEW = 3;

/** The follow-ups whose day has come, the oldest first. */
export function FollowUps({
  due,
  total,
  onAct,
  onOpen,
}: {
  due: Entry[];
  total: number;
  onAct: (entry: Entry, act: DueAct) => Promise<void>;
  onOpen: (entry: Entry) => void;
}) {
  const [busy, setBusy] = useState('');
  const [all, setAll] = useState(false);
  return (
    <HudPanel
      label="OUTREACH://FOLLOW-UPS DUE"
      status={total ? String(total) : 'CLEAR'}
      tone={total ? 'warn' : 'idle'}
      bodyClassName="px-inset py-4"
    >
      {!due.length && (
        <p className="text-sm text-dim">Nothing is due. A row with a follow-up date shows up here on that day.</p>
      )}
      <ul className="divide-y divide-phosphor/15 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0">
        {(all ? due : due.slice(0, FEW)).map((e) => {
          const late = daysLate(e.followup_due!);
          return (
            <li key={e.id} className="py-4">
              <button type="button" onClick={() => onOpen(e)} className="group block w-full min-w-0 text-left">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-sm font-semibold text-white group-hover:text-phosphor">
                    {whoOf(e)}
                  </span>
                  <span className="shrink-0 font-mono text-label tracking-label text-hud-amber">
                    {late > 0 ? `${late} ${late === 1 ? 'DAY' : 'DAYS'} LATE` : 'TODAY'}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-sm text-dim">{aboutOf(e)}</span>
                <span className="mt-0.5 block text-sm text-ink-soft">
                  {KIND_LABEL[e.kind]} on {showDay(e.sent_at ?? e.created_at)}
                </span>
              </button>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                {ACTS.map(([act, text, title]) => (
                  <button
                    key={act}
                    type="button"
                    title={title}
                    aria-label={`${text}: ${whoOf(e)}`}
                    disabled={busy === e.id}
                    onClick={async () => {
                      setBusy(e.id);
                      await onAct(e, act);
                      setBusy('');
                    }}
                    className={button + ' px-1'}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {!all && due.length > FEW && (
        <button type="button" onClick={() => setAll(true)} className={button + ' mt-4 w-full'}>
          SHOW {due.length - FEW} MORE
        </button>
      )}
      {all && total > due.length && (
        <p className="mt-4 border-t border-phosphor/15 pt-3 text-sm text-dim">
          Showing the {due.length} oldest of {total}. The next ones appear as you clear these.
        </p>
      )}
    </HudPanel>
  );
}
