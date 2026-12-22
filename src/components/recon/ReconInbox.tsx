'use client';

// RECON://INBOX (internal name scout: the flag, the tables and /api/scout keep it): what your saved searches found.
// The list on the left, the selected job on the right; on a phone the list, and a tapped job opens over it as a sheet.
// Y = yes (tailors and readies it for HACK), N = no, L = later, J / K = move. The searches are below (Searches.tsx).
// One tree for every look: looks.tsx has a look's words and drawings, recon.css its colours, type and shapes.
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { timeAgo } from '@/components/dashboard/types';
import { useApi } from '@/lib/hooks/use-api';
import { DROPS, dropWords, type Drop } from '@/lib/scout/search';
import { RECON_LOOKS, type SavedLook } from '@/lib/scout/look';
import type { JobDetail } from '@/lib/scout/view';
import { LOOKS, type Look } from './looks';
import { Searches } from './Searches';
import { useReconLook } from './use-recon-look';
import './recon.css';

interface Item {
  id: string;
  status: string;
  coverage: number;
  flags: string[];
  match_id: string;
  /** The filter of its search that leaves it out today. */
  out: Drop | null;
  saved_searches: { name: string } | null;
  match_scores: {
    score: number;
    missing_skills: string[] | null;
    jobs: {
      title: string;
      location: string | null;
      work_type: string | null;
      employer: string | null;
      experience_required: string | null;
      companies: { name: string } | null;
    };
  };
  /** Its number in the list as it was loaded, so it stays the same while you decide. */
  no: number;
}
type Answer = 'yes' | 'later' | 'no';

const WARN: Record<string, string> = {
  ghost: 'GHOST? listed over 30 days',
  repost: 'REPOST: same role came back',
  'exp not stated': 'EXP NOT STATED: check the JD',
};
const MEANS: Record<Answer, string> = {
  yes: 'Yes: saves this job in your Vault and tailors your resume and cover letter for it',
  later: 'Later: keeps this job in the list',
  no: 'No: takes this job off the list',
};
/** The years a job asks for: "0–1 YRS", "5+ YRS". */
const years = (exp: string | null) =>
  !exp ? 'NOT STATED' : exp === 'fresher' ? 'FRESHER' : exp.replace('-', '–') + ' YRS';
const place = (job: Item['match_scores']['jobs']) =>
  `${job.employer || job.companies?.name || 'Company not given'} · ${job.location || 'place not given'}`;
const high = (score: number) => score >= 75 || undefined;

const PHONE = '(max-width: 767.98px)';
const usePhone = () =>
  useSyncExternalStore(
    (changed) => {
      const m = matchMedia(PHONE);
      m.addEventListener('change', changed);
      return () => m.removeEventListener('change', changed);
    },
    () => matchMedia(PHONE).matches,
    () => false,
  );

const Row = memo(function Row({
  item,
  i,
  on,
  look,
  onPick,
}: {
  item: Item;
  i: number;
  on: boolean;
  look: Look;
  onPick: (id: string, i: number) => void;
}) {
  const { score, jobs: job } = item.match_scores;
  return (
    // --i: the rows come in one after another where a look has them do so.
    <li style={{ '--i': Math.min(i, 12) } as CSSProperties}>
      <button type="button" className="rc-row" aria-current={on || undefined} onClick={() => onPick(item.id, i)}>
        {look.file && (
          <span className="rc-file" aria-hidden="true">
            FILE <b>{look.file(item.no)}</b>
          </span>
        )}
        <span className="rc-score" data-high={high(score)}>
          {score}
          <span className="sr-only">% match</span>
        </span>
        <span className="rc-who">
          <span className="rc-row-title">{job.title}</span>
          <span className="rc-row-place">{place(job)}</span>
          <span className="rc-tags">
            <span className="rc-tag">
              <span className="sr-only">Experience: </span>
              {years(job.experience_required)}
            </span>
            {item.status === 'later' && (
              <span className="rc-tag" data-tone="later">
                LATER
              </span>
            )}
            {item.out && (
              <span className="rc-tag" data-tone="no">
                Left out: {DROPS[item.out]}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
});

function Skills({ kind, title, list }: { kind: 'have' | 'missing'; title: string; list?: string[] }) {
  return (
    <section className="rc-box" data-kind={kind}>
      <h3>
        {title}
        {!!list?.length && <span> · {list.length}</span>}
      </h3>
      {!list ? (
        <p className="rc-wait" />
      ) : list.length ? (
        <ul>
          {list.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      ) : (
        <p>
          {kind === 'have'
            ? 'No skill from your list is named in this job.'
            : 'Nothing: you have every skill it names.'}
        </p>
      )}
    </section>
  );
}

/** The selected job. `detail` comes a moment after the row: undefined while it loads, null when it could not. */
function Job({
  item,
  detail,
  look,
  retry,
}: {
  item: Item;
  detail: JobDetail | null | undefined;
  look: Look;
  retry: () => void;
}) {
  const { score, missing_skills, jobs: job } = item.match_scores;
  const remote = job.work_type === 'remote' || /\bremote\b/i.test(job.location || '');
  const posted = detail && (detail.postedAt ? 'posted ' + timeAgo(detail.postedAt) : 'posting date not given');
  const search = item.saved_searches?.name || 'a saved search';
  return (
    <>
      {look.cover?.(search)}
      {look.file && look.subject && (
        <p className="rc-subject">{look.subject(look.file(item.no), years(job.experience_required))}</p>
      )}
      <div className="rc-top">
        <div className="min-w-0">
          <p className="rc-tags">
            {detail?.ai && (
              <span className="rc-tag" data-tone="ai">
                AI COMPANY
              </span>
            )}
            {job.experience_required && <span className="rc-tag">{years(job.experience_required)}</span>}
            {remote && <span className="rc-tag">REMOTE</span>}
            {item.status === 'later' && (
              <span className="rc-tag" data-tone="later">
                LATER
              </span>
            )}
            {item.flags.map((f) => (
              <span key={f} className="rc-tag" data-tone="later">
                {WARN[f] || f}
              </span>
            ))}
            {item.out && (
              <span className="rc-tag" data-tone="no">
                Left out: {DROPS[item.out]}
              </span>
            )}
          </p>
          <h2 id="rc-title">{job.title}</h2>
          <p className="rc-place">
            {place(job)}
            {posted && ' · ' + posted}
          </p>
        </div>
        <p className="rc-match" data-high={high(score)} style={{ '--score': score } as CSSProperties}>
          <span>MATCH</span> <b>{score}%</b>
        </p>
      </div>
      <div className="rc-skills">
        {detail !== null && <Skills kind="have" title={look.have} list={detail?.have} />}
        <Skills kind="missing" title={look.missing} list={detail?.missing ?? missing_skills ?? []} />
      </div>
      {detail === undefined ? (
        <p className="rc-gist rc-wait" />
      ) : detail === null ? (
        <p className="rc-gist">
          Could not load the rest of this job.{' '}
          <button type="button" className="rc-link" onClick={retry}>
            Try again
          </button>
        </p>
      ) : (
        <p className="rc-gist">
          <b>{look.gist}</b> {detail.summary || 'the posting has no description.'}
        </p>
      )}
      <p className="rc-found">
        Your resume covers {item.coverage}% of its asks. Found by {search}.
      </p>
    </>
  );
}

export function ReconInbox({
  lastRun,
  tailored,
  saved,
}: {
  lastRun: string | null;
  tailored: number | null;
  saved: SavedLook;
}) {
  const api = useApi();
  const phone = usePhone();
  const { look: id, choose } = useReconLook(saved);
  const look = LOOKS[id ?? 'night'];
  const [items, setItems] = useState<Item[] | null>(null);
  const [trouble, setTrouble] = useState<'off' | 'failed' | null>(null);
  const [at, setAt] = useState<{ id: string | null; i: number }>({ id: null, i: 0 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [all, setAll] = useState(false);
  const [sheet, setSheet] = useState(false);
  /** Resumes tailored from here since the page was opened. */
  const [added, setAdded] = useState(0);
  const [details, setDetails] = useState<Record<string, JobDetail | null>>({});
  const asked = useRef(new Set<string>());
  const list = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    const r = await api('/api/scout/inbox').catch(() => null);
    const inbox = r?.ok ? await r.json().catch(() => null) : null;
    if (inbox && !inbox.available) return setTrouble('off');
    setTrouble(inbox ? null : 'failed');
    if (inbox) setItems((inbox.items as Item[]).map((item, n) => ({ ...item, no: n + 1 })));
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  const shown = useMemo(() => (items || []).filter((i) => all || !i.out), [items, all]);
  // The selected job by its id; when it left the list, the one that took its place.
  const found = shown.findIndex((i) => i.id === at.id);
  const cur = found >= 0 ? found : Math.max(0, Math.min(at.i, shown.length - 1));
  const job = shown[cur] as Item | undefined;
  const next = shown[cur + 1] as Item | undefined;
  // Kept by its id, also when nobody picked it, so it stays the selected one when the list around it changes.
  if (job && (job.id !== at.id || cur !== at.i)) setAt({ id: job.id, i: cur });
  const left = (items || []).filter((i) => i.out);
  const leftBy: Partial<Record<Drop, number>> = {};
  for (const i of left) leftBy[i.out!] = (leftBy[i.out!] || 0) + 1;
  const open = (items || []).filter((i) => !i.out);
  const counts = items && {
    waiting: open.filter((i) => i.status === 'new').length,
    later: open.filter((i) => i.status === 'later').length,
    tailored: tailored === null ? null : tailored + added,
  };

  // The selected job's detail, and the next one's so J shows it at once. The pause skips jobs passed by quickly.
  const want = [job?.match_id, next?.match_id].filter(Boolean).join();
  const fetchDetails = useCallback(
    (ids: string) => {
      for (const m of ids.split(',').filter((x) => x && !asked.current.has(x))) {
        asked.current.add(m);
        api('/api/match/' + m)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
          .then((d: JobDetail | null) => setDetails((known) => ({ ...known, [m]: d })));
      }
    },
    [api],
  );
  useEffect(() => {
    const t = setTimeout(() => fetchDetails(want), 80);
    return () => clearTimeout(t);
  }, [want, fetchDetails]);
  const retry = (m: string) => {
    asked.current.delete(m);
    setDetails((known) => Object.fromEntries(Object.entries(known).filter(([k]) => k !== m)));
    fetchDetails(m);
  };

  const pick = useCallback((id: string, i: number) => {
    setAt({ id, i });
    if (matchMedia(PHONE).matches) setSheet(true);
  }, []);

  const decide = useCallback(
    async (item: Item, i: number, status: Answer) => {
      setAt({ id: item.id, i });
      setBusy(true);
      setNote(status === 'yes' ? 'Tailoring your resume and cover letter…' : '');
      const r = await api('/api/scout/inbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status }),
      }).catch(() => null);
      const out = await r?.json().catch(() => null);
      setBusy(false);
      const { title } = item.match_scores.jobs;
      // 409: closed or decided since the page was opened. Its card goes, and the note says why.
      if (!r?.ok && r?.status !== 409) return setNote('Could not save that. Try again.');
      if (!r.ok) setNote(`${title}: ${out?.error}`);
      else if (status === 'later') setNote(`Kept for later: ${title}.`);
      else if (status === 'yes') {
        if (out.ready) setAdded((n) => n + 1);
        setNote(
          out.ready
            ? `Ready to apply: ${title} is in the Vault. Open it there and press ↯ HACK.`
            : `${title} is in the Vault, but its resume was not tailored: ${(out.error || 'something went wrong').replace(/\.$/, '')}. INFILTRATE there tries again.`,
        );
      }
      // One kept for later counts as wanted: your filters no longer leave it out (the inbox API says the same).
      const kept = r.ok && status === 'later' ? [{ ...item, status, out: null }] : [];
      setItems((list) => (list || []).flatMap((i) => (i.id === item.id ? kept : [i])));
    },
    [api],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Ctrl+L and Ctrl+N are the browser's, and a letter in a dropdown picks its option.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!job || (e.target as HTMLElement)?.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'k') {
        const i = Math.max(0, Math.min(cur + (k === 'j' ? 1 : -1), shown.length - 1));
        setAt({ id: shown[i].id, i });
        const row = list.current?.children[i]?.querySelector('button');
        row?.scrollIntoView({ block: 'nearest' });
        if (document.activeElement?.classList.contains('rc-row')) row?.focus({ preventScroll: true });
      } else if (busy) return;
      else if (k === 'y') void decide(job, cur, 'yes');
      else if (k === 'n') void decide(job, cur, 'no');
      else if (k === 'l') void decide(job, cur, 'later');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [shown, cur, job, busy, decide]);

  // Another job in the same panel: its entrance plays again, and the phone's sheet goes back to the top. A new `key` would do that too, and drop the keyboard
  // focus from the button you just pressed.
  useLayoutEffect(() => {
    for (const a of panel.current?.getAnimations({ subtree: true }) || []) {
      a.cancel();
      a.play();
    }
    dialog.current?.scrollTo(0, 0);
  }, [job?.id]);

  // The phone's sheet: a modal dialog, with a history entry so the phone's Back closes it and stays on the page.
  const closed = useCallback(() => {
    setSheet(false);
    if (history.state?.rcSheet) history.back();
    list.current?.querySelector<HTMLElement>('[aria-current]')?.focus();
  }, []);
  useEffect(() => {
    if (!sheet) return;
    const d = dialog.current;
    // The phone was turned: the job is beside the list there, and the sheet went without a close event.
    if (!d) return closed();
    if (!d.open) {
      d.showModal();
      history.pushState({ rcSheet: true }, '');
    }
    const back = () => d.close();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [sheet, phone, closed]);
  useEffect(() => {
    if (!job) dialog.current?.close();
  }, [job]);
  if (trouble === 'off')
    return (
      <main className="rc" data-recon={id ?? undefined}>
        <p className="rc-wrap">
          Recon is not switched on for this account.{' '}
          <Link href="/dashboard" className="rc-link">
            Back to the dashboard
          </Link>
        </p>
      </main>
    );

  // Beside the list on a wide screen; on a phone over the list while no sheet is open, and in the sheet.
  const status = (
    <p role="status" className="rc-note">
      {note}
    </p>
  );
  const answer = (a: Answer, words: string, key: string) => (
    <button
      type="button"
      className="rc-act"
      data-kind={a}
      title={MEANS[a]}
      aria-keyshortcuts={key.toLowerCase()}
      // Not `disabled`: a disabled button drops the keyboard focus it has.
      aria-disabled={busy || undefined}
      onClick={() => job && !busy && void decide(job, cur, a)}
    >
      {words}
      <kbd aria-hidden="true">{key}</kbd>
    </button>
  );
  const side: ReactNode = job && (
    <>
      {phone && (
        <button type="button" className="rc-back" onClick={() => dialog.current?.close()}>
          ← Back to the list
        </button>
      )}
      {status}
      <article ref={panel} className="rc-job" aria-labelledby="rc-title">
        <Job item={job} detail={details[job.match_id]} look={look} retry={() => retry(job.match_id)} />
        <div className="rc-actions">
          {answer('yes', look.yes, 'Y')}
          {answer('later', look.later, 'L')}
          {answer('no', look.no, 'N')}
          <span className="rc-move">
            <kbd>J</kbd> <kbd>K</kbd> {look.move}
          </span>
        </div>
      </article>
    </>
  );

  return (
    <main className="rc" data-recon={id ?? undefined}>
      <div className="rc-wrap">
        <div className="rc-bar">
          <Link href="/dashboard" className="rc-home">
            ← DASHBOARD
          </Link>
          <div role="group" aria-label="Look" className="rc-looks">
            {RECON_LOOKS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={l === id}
                onClick={async () => {
                  if (!(await choose(l))) setNote('Could not save the look. It lasts until you reload the page.');
                }}
              >
                {LOOKS[l].name}
              </button>
            ))}
          </div>
        </div>
        <header className="rc-head">
          {look.emblem}
          <div className="rc-titles">
            <p className="rc-eyebrow">{look.eyebrow(lastRun)}</p>
            <h1>Recon inbox</h1>
            <p className="rc-line">{look.line(counts, lastRun)}</p>
          </div>
          <dl className="rc-counts">
            {(['waiting', 'later', 'tailored'] as const).map((k) => (
              <div key={k} data-count={k}>
                <dt>{k.toUpperCase()}</dt>
                <dd>{counts?.[k] ?? '–'}</dd>
              </div>
            ))}
          </dl>
        </header>

        {(phone || !job) && status}
        {trouble && <p className="rc-card">Could not load the inbox. Reload the page to try again.</p>}
        {/* After a failed refresh the jobs already here stay. */}
        {(items || !trouble) && (
          <div className="rc-body" data-empty={(!!items && !job) || undefined}>
            <section aria-label="Inbox" className="rc-inbox">
              {!!left.length && (
                <div data-testid="left-out" className="rc-left">
                  <p>
                    <b>{left.length} found earlier, left out by your filters</b>: {dropWords(leftBy)}
                  </p>
                  <button type="button" aria-pressed={all} onClick={() => setAll(!all)} className="rc-small">
                    {all ? 'HIDE THEM' : 'SHOW THEM'}
                  </button>
                </div>
              )}
              {!items ? (
                <p className="rc-wait" role="status">
                  <span className="sr-only">Loading the inbox</span>
                </p>
              ) : job ? (
                <>
                  <a href="#rc-title" className="rc-skip">
                    Skip to the selected job
                  </a>
                  <ul ref={list} className="rc-list" aria-label="Jobs in the inbox">
                    {shown.map((item, i) => (
                      <Row key={item.id} item={item} i={i} on={i === cur} look={look} onPick={pick} />
                    ))}
                  </ul>
                </>
              ) : (
                <p className="rc-card">
                  {look.empty}{' '}
                  <a href="#searches" className="rc-link">
                    Edit your searches
                  </a>
                </p>
              )}
            </section>
            {phone ? (
              <dialog ref={dialog} className="rc-side" aria-labelledby="rc-title" onClose={closed}>
                {side}
              </dialog>
            ) : (
              <div className="rc-side">{side}</div>
            )}
          </div>
        )}

        <Searches onChange={load} />
      </div>
    </main>
  );
}
