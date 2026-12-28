'use client';

// RECON://INBOX (internal name scout: the flag, the tables and /api/scout keep it): what your saved searches found.
// The list on the left, the selected job on the right; on a phone the list, and a tapped job opens over it as a sheet.
// Y = yes, N = no, L = later, J / K = move. The searches are below (Searches.tsx).
// A Yes answers at once: the job moves to the top of the list and the Recon worker tailors for it (lib/scout/yes.ts)
// while you go on; when it is ready it can be HACKed from here. Before migration 049 the page waits for the tailoring.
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
import { SYNC_CHANNEL, tellOtherTabs, useHack } from '@/components/dashboard/use-hack';
import { Toast, type Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';
import { DROPS, dropWords, type Drop } from '@/lib/scout/search';
import { SENDS_ITSELF } from '@/lib/site';
import { RECON_LOOKS, type SavedLook } from '@/lib/scout/look';
import type { JobDetail } from '@/lib/scout/view';
import type { TailorState } from '@/lib/scout/yes';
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
      /** Where HACK opens it. Only on a job you said yes to. */
      form_url?: string;
      apply_url?: string;
      resolved_url?: string | null;
    };
  };
  /** Set once you said yes. */
  tailor_state?: TailorState;
  tailor_at?: string;
  tailor_tries?: number;
  tailor_error?: string | null;
  sent?: number;
  /** Its number in the list as it was loaded, so it stays the same while you decide. */
  no: number;
}
type Answer = 'yes' | 'later' | 'no';
const inWork = (i: Item) => i.tailor_state === 'queued' || i.tailor_state === 'running';
const company = (i: Item) => i.match_scores.jobs.employer || i.match_scores.jobs.companies?.name || 'this company';
/** The yes list opens with this many; a button shows the rest. */
const YES_FIRST = 3;
/** How often the page looks at jobs that are being tailored. */
const WATCH_MS = 3_000;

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
  onHack,
}: {
  item: Item;
  i: number;
  on: boolean;
  look: Look;
  onPick: (id: string, i: number) => void;
  onHack?: (matchId: string) => void;
}) {
  const { score, jobs: job } = item.match_scores;
  const stage = item.tailor_state;
  return (
    // --i: the rows come in one after another where a look has them do so.
    <li data-stage={stage} style={{ '--i': Math.min(i, 12) } as CSSProperties}>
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
          {stage && <span className="rc-stage">{look.stage[stage]}</span>}
          <span className="rc-tags" hidden={!!stage}>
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
      {stage === 'ready' && onHack && (
        <button
          type="button"
          className="rc-hack"
          aria-label={`HACK: open the form of ${job.title}`}
          onClick={() => onHack(item.match_id)}
        >
          {look.hack}
        </button>
      )}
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
          <h2 id="rc-title" tabIndex={-1}>
            {job.title}
          </h2>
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
  /** The jobs you said yes to. Null before migration 049: then a Yes waits for its tailoring. */
  const [yes, setYes] = useState<Item[] | null>(null);
  const [allYes, setAllYes] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);
  /** Yeses on their way to the server: a list read meanwhile does not know them yet. */
  const sending = useRef(new Set<string>());
  /** Counts what you decided and what the worker finished, so a read that began before is not taken for news. */
  const moves = useRef(0);
  /** Looks at the yes list asked for since the one on its way began. */
  const looks = useRef(0);
  const [details, setDetails] = useState<Record<string, JobDetail | null>>({});
  const asked = useRef(new Set<string>());
  /** A button under the job was pressed: it may leave the page, with the keyboard's focus on it. */
  const pressed = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);

  // What the server says of the yes list, put in; a job that just became ready or failed is announced.
  const yesNow = useRef<Item[]>([]);
  useEffect(() => {
    yesNow.current = yes ?? [];
  }, [yes]);
  const hackRef = useRef<((matchId: string) => void) | null>(null);
  const takeYes = useCallback((list: Item[] | null) => {
    if (!list) return setYes(null);
    const before = new Map(yesNow.current.map((i) => [i.id, i]));
    const known = new Set(list.map((i) => i.id));
    for (const item of list) {
      const was = before.get(item.id);
      if (was && was.tailor_state !== item.tailor_state) moves.current++;
      if (!was || !inWork(was) || inWork(item)) continue;
      const what = `${item.match_scores.jobs.title} at ${company(item)}`;
      const ready = item.tailor_state === 'ready';
      if (ready) setAdded((n) => n + 1);
      const text = ready ? `Ready to apply: ${what}.` : `Not tailored: ${what}. ${item.tailor_error || ''}`;
      // A phone's open sheet lies over the toast: its own line says it there.
      const covered = dialog.current?.open;
      setNote(covered ? text : '');
      if (!covered)
        setNotice({
          tone: ready ? 'ok' : 'alert',
          text,
          // Looked up when it is pressed: the one from here does not know yet that the job is ready.
          action:
            ready && hackRef.current ? { label: '↯ HACK', run: () => hackRef.current?.(item.match_id) } : undefined,
        });
    }
    setYes([
      ...yesNow.current.filter((i) => sending.current.has(i.id) && !known.has(i.id)),
      ...list.map((i) => ({ ...i, no: before.get(i.id)?.no ?? 0 })),
    ]);
  }, []);
  /** One look at a time, so an older answer never lands on a newer one. Asked again meanwhile, it looks once more. */
  const watch = useCallback(async () => {
    if (looks.current++) return;
    let seen;
    do {
      seen = looks.current;
      const since = moves.current;
      const r = await api('/api/scout/inbox?yes=1').catch(() => null);
      const inbox = r?.ok ? await r.json().catch(() => null) : null;
      // A read that failed changes nothing: the next one comes in a moment.
      if (inbox?.available && since === moves.current) takeYes(inbox.yes);
    } while (looks.current !== seen);
    looks.current = 0;
  }, [api, takeYes]);

  const load = useCallback(async () => {
    let inbox, since;
    // Something was decided or finished while it was read: that list is old, so it is read again.
    do {
      since = moves.current;
      const r = await api('/api/scout/inbox').catch(() => null);
      inbox = r?.ok ? await r.json().catch(() => null) : null;
    } while (inbox && since !== moves.current);
    if (inbox && !inbox.available) return setTrouble('off');
    setTrouble(inbox ? null : 'failed');
    if (!inbox) return;
    takeYes(inbox.yes ?? null);
    setItems(
      (inbox.items as Item[]).filter((i) => !sending.current.has(i.id)).map((item, n) => ({ ...item, no: n + 1 })),
    );
  }, [api, takeYes]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  // While something is being tailored the page looks again every few seconds, and on every return to its tab or window
  // and after a change in another RADAR tab: a job applied to there is not to be HACKed here.
  const working = (yes || []).some(inWork);
  const queue = !!yes;
  useEffect(() => {
    if (!queue) return;
    const look = () => document.visibilityState === 'visible' && void watch();
    const t = working ? setInterval(look, WATCH_MS) : undefined;
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SYNC_CHANNEL);
    if (channel) channel.onmessage = () => void watch();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      clearInterval(t);
      channel?.close();
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, [queue, working, watch]);

  const yesShown = useMemo(() => (allYes ? yes || [] : (yes || []).slice(0, YES_FIRST)), [yes, allYes]);
  const undecided = useMemo(() => (items || []).filter((i) => all || !i.out), [items, all]);
  const shown = useMemo(() => [...yesShown, ...undecided], [yesShown, undecided]);
  // The selected job by its id; when it left the list, the one that took its place.
  const found = shown.findIndex((i) => i.id === at.id);
  // On opening the page that is the first one to decide on, not one you said yes to.
  const cur = found >= 0 ? found : Math.max(0, Math.min(at.id ? at.i : yesShown.length, shown.length - 1));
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

  const patch = useCallback(
    async (body: Record<string, unknown>, url = '/api/scout/inbox') => {
      const r = await api(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null);
      return { r, out: await r?.json().catch(() => null) };
    },
    [api],
  );

  /** Yes with the queue: the job moves up at once, the next one is shown, and the server hears of it meanwhile. */
  const sayYes = useCallback(
    async (item: Item) => {
      if (sending.current.has(item.id)) return;
      const retry = !!item.tailor_state;
      const { title } = item.match_scores.jobs;
      const queued: Item = {
        ...item,
        status: 'yes',
        out: null,
        tailor_state: 'queued',
        tailor_at: new Date().toISOString(),
        tailor_tries: 0,
        tailor_error: null,
      };
      sending.current.add(item.id);
      moves.current++;
      setNote(`Tailoring your resume and cover letter for ${title}. You can go on meanwhile.`);
      setYes((list) => (retry ? (list || []).map((i) => (i.id === item.id ? queued : i)) : [queued, ...(list || [])]));
      if (!retry) {
        const k = undecided.findIndex((i) => i.id === item.id);
        const after = undecided[k + 1] ?? undecided[k - 1];
        if (after) setAt({ id: after.id, i: 0 });
        setItems((list) => (list || []).filter((i) => i.id !== item.id));
      }
      const { r, out } = await patch({ id: item.id, status: 'yes' });
      sending.current.delete(item.id);
      moves.current++;
      if (r?.ok) return void watch();
      setYes((list) =>
        retry ? (list || []).map((i) => (i.id === item.id ? item : i)) : (list || []).filter((i) => i.id !== item.id),
      );
      if (r?.status === 409) return setNote(`${title}: ${out?.error}`);
      setNote(`Could not save your yes for ${title}. Try again.`);
      if (!retry) setItems((list) => [...(list || []), item].sort((a, b) => a.no - b.no));
    },
    [patch, undecided, watch],
  );
  const takeOff = async (item: Item) => {
    const { r } = await patch({ id: item.id, status: 'off' });
    if (!r?.ok) return setNote('Could not save that. Try again.');
    moves.current++;
    setYes((list) => (list || []).filter((i) => i.id !== item.id));
    setNote(`${item.match_scores.jobs.title} is off this list. It stays in the Vault.`);
  };

  const { extension, hack, notes } = useHack({
    find: (id) => {
      const i = (yes || []).find((y) => y.match_id === id);
      const j = i?.match_scores.jobs;
      if (!i || !j) return undefined;
      return {
        id,
        status: 'saved',
        job: {
          title: j.title,
          apply_url: j.apply_url || '',
          form_url: j.form_url || '',
          resolved_url: j.resolved_url,
          company: { name: company(i) },
        },
      };
    },
    // The server leaves a role you applied to out of the yes list, and HACK asks it again before a tab opens.
    twin: () => undefined,
    sentTo: (name) => (yes || []).find((i) => company(i) === name)?.sent ?? 0,
    setStatus: async (ids, to, tailoredId = null) => {
      const { r } = await patch({ ids, status: to, resumeVersionId: tailoredId }, '/api/vault');
      if (!r?.ok) setNotice({ tone: 'alert', text: 'Could not save that change. Check your connection.' });
      else tellOtherTabs();
      void watch();
    },
    remove: (id) => setYes((list) => (list || []).filter((i) => i.match_id !== id)),
    reload: watch,
    notify: setNotice,
  });
  const onHack = useCallback((matchId: string) => hackRef.current?.(matchId), []);
  useEffect(() => {
    hackRef.current = extension ? (id) => void hack(id) : null;
  });

  const decide = useCallback(
    async (item: Item, i: number, status: Answer) => {
      if (status === 'yes' && queue) return sayYes(item);
      setAt({ id: item.id, i });
      setBusy(true);
      setNote(status === 'yes' ? 'Tailoring your resume and cover letter…' : '');
      const { r, out } = await patch({ id: item.id, status });
      moves.current++;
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
    [patch, queue, sayYes],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Ctrl+L and Ctrl+N are the browser's, and a letter in a dropdown picks its option.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (!job || (e.target as HTMLElement)?.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      // A key held down repeats: that moves through the list, and decides on nothing.
      if (e.repeat && k !== 'j' && k !== 'k') return;
      if (k === 'j' || k === 'k') {
        const i = Math.max(0, Math.min(cur + (k === 'j' ? 1 : -1), shown.length - 1));
        setAt({ id: shown[i].id, i });
        const row = list.current?.querySelectorAll<HTMLElement>('.rc-row')[i];
        row?.scrollIntoView({ block: 'nearest' });
        if (document.activeElement?.classList.contains('rc-row')) row?.focus({ preventScroll: true });
      } else if (busy || job.tailor_state) return;
      else if (k === 'y') void decide(job, cur, 'yes');
      else if (k === 'n') void decide(job, cur, 'no');
      else if (k === 'l') void decide(job, cur, 'later');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [shown, cur, job, busy, decide]);

  // TRY AGAIN, CLEAR and a Yes on the last job take their own button away: the keyboard goes on from the job's title.
  const stage = job?.tailor_state;
  useLayoutEffect(() => {
    if (pressed.current && document.activeElement === document.body) document.getElementById('rc-title')?.focus();
    pressed.current = false;
  }, [job?.id, stage]);

  // Another job in the same panel: its entrance plays again, and the phone's sheet goes back to the top. A new `key`
  // would do that too, and drop the keyboard focus from the button you just pressed.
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
  const again = (job?.tailor_tries ?? 0) > 0 && stage === 'queued';
  const why = job?.tailor_error?.replace(/\.$/, '');
  /** Under a job you said yes to, in place of the three answers: how far it is and what you can do. */
  const chosen = job && stage && (
    <div className="rc-chosen" data-stage={stage}>
      <p className="rc-stage">{look.stage[stage]}</p>
      <p>
        {stage === 'ready'
          ? (why
              ? `Your tailored resume is in the Vault. ${why}. `
              : 'Your tailored resume and cover letter are in the Vault. ') +
            (extension
              ? `HACK opens the form in a new tab and fills it${why ? ', with a letter if it asks for one' : ''}. ${SENDS_ITSELF}`
              : 'Apply from a computer with the RADAR extension, or open the job in the Vault.')
          : stage === 'failed'
            ? `${why || 'Something went wrong'}. The job is safe in your Vault.`
            : again
              ? `${why}. RADAR tries again by itself.`
              : 'RADAR is fitting your resume to this job and writing the cover letter. You can go on with the next one.'}
      </p>
      {inWork(job) && <span className="rc-thread" aria-hidden="true" />}
      {notes[job.match_id] && <p>{notes[job.match_id]}</p>}
    </div>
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
        {chosen}
        <div className="rc-actions" data-stage={stage} onClickCapture={() => (pressed.current = true)}>
          {!stage ? (
            <>
              {answer('yes', look.yes, 'Y')}
              {answer('later', look.later, 'L')}
              {answer('no', look.no, 'N')}
            </>
          ) : (
            <>
              {stage === 'ready' && extension && (
                <button type="button" className="rc-act" data-kind="yes" onClick={() => onHack(job.match_id)}>
                  {look.hack}
                </button>
              )}
              {stage === 'failed' && (
                <button type="button" className="rc-act" data-kind="yes" onClick={() => void sayYes(job)}>
                  {look.again}
                </button>
              )}
              <Link href="/dashboard" className="rc-act" data-kind="later">
                VAULT
              </Link>
              {!inWork(job) && (
                <button
                  type="button"
                  className="rc-act"
                  data-kind="no"
                  title="Takes this job off the list. It stays in the Vault."
                  onClick={() => void takeOff(job)}
                >
                  {look.off}
                </button>
              )}
            </>
          )}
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
                  <div ref={list} className="rc-lists">
                    {!!yes?.length && (
                      <section aria-labelledby="rc-chosen" className="rc-yes">
                        <div className="rc-yes-head">
                          <h2 id="rc-chosen">
                            {look.chosen} <span>· {yes.length}</span>
                          </h2>
                          {yes.length > YES_FIRST && (
                            <button
                              type="button"
                              aria-expanded={allYes}
                              onClick={() => setAllYes(!allYes)}
                              className="rc-small"
                            >
                              {allYes ? 'SHOW FEWER' : 'SHOW ALL'}
                            </button>
                          )}
                        </div>
                        <ul className="rc-list">
                          {yesShown.map((item, i) => (
                            <Row
                              key={item.id}
                              item={item}
                              i={i}
                              on={i === cur}
                              look={look}
                              onPick={pick}
                              onHack={extension ? onHack : undefined}
                            />
                          ))}
                        </ul>
                      </section>
                    )}
                    <ul className="rc-list" aria-label="Jobs in the inbox">
                      {undecided.map((item, n) => {
                        const i = yesShown.length + n;
                        return <Row key={item.id} item={item} i={i} on={i === cur} look={look} onPick={pick} />;
                      })}
                    </ul>
                    {!undecided.length && <p className="rc-card">{look.empty}</p>}
                  </div>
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
      <Toast notice={notice} onClose={closeNotice} raised={phone} />
    </main>
  );
}
