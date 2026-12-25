import { KIND_LABEL, STATUSES, type Entry, type Status } from '@/lib/outreach/entry';
import { aboutOf, showDay, statusLabel, whoOf } from './shared';

const TONE: Record<Status, string> = {
  planned: 'border-dim/50 text-dim',
  drafted: 'border-dim/50 text-dim',
  sent: 'border-phosphor/40 text-phosphor',
  applied: 'border-phosphor/40 text-phosphor',
  replied: 'border-hud-cyan/60 text-hud-cyan',
  interview: 'border-hud-amber/60 text-hud-amber',
  rejected: 'border-hud-red/50 text-hud-red',
  no_reply: 'border-dim/50 text-dim',
  closed: 'border-dim/50 text-dim',
};

// Lucide's user, briefcase and mail (ISC licence, lucide.dev).
const ICON = {
  profile: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  job: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M2 6h20v14H2z',
  mail: 'M2 4h20v16H2zM22 7l-10 7L2 7',
};
/** An icon that opens a link. In a wide row a missing one keeps its place, so the icons stand in columns. */
function IconLink({ icon, href, name }: { icon: keyof typeof ICON; href?: string | null; name: string }) {
  const mail = icon === 'mail';
  if (!href || !(mail || /^https?:\/\//i.test(href)))
    return <span className="hidden h-9 w-9 @2xl:block" aria-hidden="true" />;
  return (
    <a
      href={mail ? 'mailto:' + href : href}
      {...(!mail && { target: '_blank', rel: 'noopener noreferrer' })}
      aria-label={name}
      title={name}
      className="grid h-11 w-11 place-items-center text-phosphor-low transition-colors hover:bg-phosphor/10 hover:text-phosphor md:h-9 md:w-9"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={ICON[icon]} />
      </svg>
    </a>
  );
}

// Narrow: a card of three lines, then two. Wide: one row whose columns line up from row to row (the list is the @container).
const ROW =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 [grid-template-areas:'who_who''status_links''when_when'] " +
  "@md:grid-cols-[minmax(0,1fr)_8.5rem] @md:[grid-template-areas:'who_status''when_links'] " +
  "@2xl:grid-cols-[minmax(0,1fr)_8.5rem_7rem_7.5rem] @2xl:[grid-template-areas:'who_status_links_when']";

/** One logged act. Its name opens the details; its status changes in place. */
export function EntryRow({
  entry: e,
  onOpen,
  onStatus,
}: {
  entry: Entry;
  onOpen: () => void;
  onStatus: (status: Status) => void;
}) {
  const who = whoOf(e);
  const about = aboutOf(e);
  return (
    <li className={ROW}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${who}, ${KIND_LABEL[e.kind]}`}
        className="group min-h-11 min-w-0 text-left [grid-area:who]"
      >
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="truncate text-sm font-semibold text-white group-hover:text-phosphor">{who}</span>
          <span className="shrink-0 font-mono text-label tracking-label text-phosphor-low">
            {KIND_LABEL[e.kind].toUpperCase()}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-sm text-dim">{about || e.message_summary || 'No details yet'}</span>
      </button>
      <select
        aria-label={'Status of ' + who}
        value={e.status}
        onChange={(ev) => onStatus(ev.target.value as Status)}
        className={
          'min-h-11 w-34 cursor-pointer border bg-black px-2 font-mono text-base font-bold [grid-area:status] md:min-h-9 md:text-label md:tracking-label ' +
          TONE[e.status]
        }
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {statusLabel(s)}
          </option>
        ))}
      </select>
      <span className="flex justify-end [grid-area:links] @2xl:justify-start">
        <IconLink icon="profile" href={e.person_profile_url} name={'Profile of ' + who} />
        <IconLink icon="job" href={e.job_url ?? e.company_careers_url} name={'Job page: ' + (e.job_title ?? who)} />
        <IconLink icon="mail" href={e.person_email} name={'Mail ' + (e.person_email ?? '')} />
      </span>
      <span className="flex min-w-0 gap-3 font-mono text-label [grid-area:when] @2xl:block @2xl:text-right">
        <span className="shrink-0 whitespace-nowrap text-phosphor-low tabular-nums">
          {showDay(e.sent_at ?? e.created_at)}
        </span>
        <span className="block truncate text-dim" title={e.done_by}>
          {e.done_by}
        </span>
      </span>
    </li>
  );
}
