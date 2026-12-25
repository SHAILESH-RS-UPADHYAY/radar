'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { HudPanel, SignalTrace } from '@/components/hud/Hud';
import { Modal } from '@/components/hud/Modal';
import { RadarLogo } from '@/components/hud/RadarLogo';
import { Toast, type Notice } from '@/components/hud/Toast';
import { Counters } from '@/components/outreach/Counters';
import { EntryForm } from '@/components/outreach/EntryForm';
import { EntryRow } from '@/components/outreach/EntryRow';
import { FollowUps, type DueAct } from '@/components/outreach/FollowUps';
import { ImportLog } from '@/components/outreach/ImportLog';
import {
  button,
  field,
  inDays,
  showDay,
  solid,
  statusLabel,
  whoOf,
  type Ask,
  type Page,
  type Patch,
} from '@/components/outreach/shared';
import { useApi } from '@/lib/hooks/use-api';
import { KIND_LABEL, KINDS, STATUSES, type Entry, type EntryPatch, type Kind, type Status } from '@/lib/outreach/entry';

const PAGE = 50;
const NONE = { q: '', kinds: [] as Kind[], statuses: [] as Status[] };
const SORTS = { newest: 'Newest first', oldest: 'Oldest first', company: 'By company', followup: 'By follow-up date' };

export default function OutreachPage() {
  const api = useApi();
  /** The counters and the follow-ups due. */
  const [top, setTop] = useState<Page | null>(null);
  const [list, setList] = useState<Page | null>(null);
  const [filter, setFilter] = useState(NONE);
  const [sort, setSort] = useState<keyof typeof SORTS>('newest');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [open, setOpen] = useState<'new' | 'import' | null>(null);
  const [editing, setEditing] = useState<Entry | null>(null);
  /** A form that is closing can be opened again: the next one starts empty. */
  const [logged, setLogged] = useState(0);
  /** The row that was there already when the same act was logged again. */
  const [found, setFound] = useState<Entry | null>(null);

  const foundNote = useRef<HTMLDivElement>(null);
  const foundId = found?.id;
  // Braces: Chrome's scrollIntoView gives back a promise, which React would call as the effect's clean-up.
  useEffect(() => {
    foundNote.current?.scrollIntoView({ block: 'center' });
  }, [foundId]);

  const ask: Ask = useCallback(
    async (path, method = 'GET', body) => {
      const res = await api('/api/outreach' + path, {
        method,
        ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `That did not work (error ${res.status}). Try again.`);
      return d;
    },
    [api],
  );
  const say = (err: unknown) => setNotice({ tone: 'alert', text: (err as Error).message });

  /** The counters are extra: when they fail, the list says what is wrong. */
  const loadTop = useCallback(() => {
    const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
    return ask<Page>(`?stats=1&due=1&sort=followup&limit=${PAGE}&tz=${tz}`).then(setTop, () => null);
  }, [ask]);
  // Only the answer to the last question counts: an earlier one can arrive after it.
  const asked = useRef(0);
  const { q, kinds, statuses } = filter;
  const loadList = useCallback(
    async (offset = 0) => {
      const mine = ++asked.current;
      const query = new URLSearchParams({ sort, limit: String(PAGE), offset: String(offset) });
      if (q.trim()) query.set('q', q.trim());
      if (kinds.length) query.set('kind', kinds.join());
      if (statuses.length) query.set('status', statuses.join());
      setBusy(true);
      try {
        const page = await ask<Page>('?' + query);
        if (mine !== asked.current) return;
        setError('');
        setList((was) => {
          if (!offset || !was) return page;
          // A row logged meanwhile moves the others down, so the next page can start with one that is here.
          const here = new Set(was.entries.map((e) => e.id));
          return { ...page, entries: [...was.entries, ...page.entries.filter((e) => !here.has(e.id))] };
        });
      } catch (err) {
        if (mine === asked.current) setError((err as Error).message);
      } finally {
        if (mine === asked.current) setBusy(false);
      }
    },
    [ask, q, kinds, statuses, sort],
  );
  useEffect(() => void loadTop(), [loadTop]);
  useEffect(() => {
    const timer = setTimeout(() => void loadList(), q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [loadList, q]);
  const reload = () => Promise.all([loadTop(), loadList()]);

  const patch: Patch = async (id, change) => {
    const { entry } = await ask<{ entry: Entry }>('/' + id, 'PATCH', change);
    setList((l) => l && { ...l, entries: l.entries.map((e) => (e.id === id ? entry : e)) });
    setFound((f) => (f?.id === id ? entry : f));
    void loadTop();
    return entry;
  };
  const setStatus = async (e: Entry, status: Status) => {
    // Shown at once; a refusal puts the old one back.
    const show = (s: Status) =>
      setList((l) => l && { ...l, entries: l.entries.map((x) => (x.id === e.id ? { ...x, status: s } : x)) });
    show(status);
    try {
      await patch(e.id, { status });
      setNotice({ tone: 'ok', text: `${whoOf(e)} is now ${statusLabel(status).toLowerCase()}.` });
    } catch (err) {
      show(e.status);
      say(err);
    }
  };
  const act = async (e: Entry, what: DueAct) => {
    try {
      if (what === 'done') {
        const { person_name, person_role, person_profile_url, person_email, company, job_title, job_url } = e;
        await ask('', 'POST', {
          ...{ kind: 'followup', status: 'sent', sent_at: new Date().toISOString() },
          ...{ person_name, person_role, person_profile_url, person_email, company, job_title, job_url },
          message_summary: `Follow-up to the ${KIND_LABEL[e.kind]} of ${showDay(e.sent_at ?? e.created_at)}`,
        });
      }
      await patch(e.id, {
        followup_due: what === 'snooze' ? inDays(3) : null,
        ...(what === 'replied' && { status: 'replied', last_reply_at: new Date().toISOString() }),
      });
      if (what === 'done') void loadList();
      const says = { replied: 'marked as replied', done: 'followed up today', snooze: 'due again in 3 days' };
      setNotice({ tone: 'ok', text: `${whoOf(e)}: ${says[what]}.` });
    } catch (err) {
      say(err);
    }
  };
  const log = async (values: EntryPatch) => {
    type Logged = { entry: Entry; created: boolean; updated?: boolean };
    const { entry, created, updated } = await ask<Logged>('', 'POST', values);
    setOpen(null);
    setLogged((n) => n + 1);
    setFound(created || updated ? null : entry);
    if (created) setNotice({ tone: 'ok', text: `${whoOf(entry)} is logged.` });
    if (updated)
      setNotice({
        tone: 'ok',
        text: `${whoOf(entry)} was planned and is now ${statusLabel(entry.status).toLowerCase()}.`,
      });
    void reload();
  };
  const exportCsv = async () => {
    try {
      const res = await api('/api/outreach/export');
      if (!res.ok) throw new Error(`The export did not work (error ${res.status}). Try again.`);
      const url = URL.createObjectURL(await res.blob());
      Object.assign(document.createElement('a'), { href: url, download: 'outreach.csv' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      say(err);
    }
  };

  const filtered = !!(q.trim() || kinds.length || statuses.length);
  const add = (key: 'kinds' | 'statuses', value: string) =>
    setFilter((f) => ({ ...f, [key]: [...f[key], value] }) as typeof f);
  const chips = [
    ...kinds.map((k) => ['kinds', k, KIND_LABEL[k].toUpperCase()] as const),
    ...statuses.map((s) => ['statuses', s, statusLabel(s)] as const),
  ];
  const row = (e: Entry) => (
    <EntryRow key={e.id} entry={e} onOpen={() => setEditing(e)} onStatus={(s) => void setStatus(e, s)} />
  );
  const [shown, total] = [list?.entries.length ?? 0, list?.total ?? 0];

  return (
    <div className="relative min-h-screen bg-void">
      <div className="hud-grid pointer-events-none fixed inset-0" aria-hidden="true" />
      <header className="sticky top-0 z-40 border-b border-phosphor/15 bg-black/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/" aria-label="RADAR home">
            <RadarLogo />
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className={button}>
              DASHBOARD
            </Link>
            <UserButton
              appearance={{ elements: { userButtonAvatarBox: 'h-8 w-8 rounded-none border border-phosphor/40' } }}
            />
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10">
        <p className="font-mono text-label tracking-label text-phosphor-mid">{'// OUTREACH'}</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
          <div className="min-w-0">
            <div className="flex items-baseline gap-4">
              <h1 className="font-mono text-3xl font-bold tracking-tight text-white sm:text-4xl">
                OUTREACH<span className="caret-blink text-phosphor">_</span>
              </h1>
              <SignalTrace />
            </div>
            <p className="mt-2 text-sm text-dim">Every message, mail and application, logged once.</p>
          </div>
          {list?.ready && (
            <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:gap-3">
              <button type="button" onClick={() => setOpen('new')} className={solid}>
                LOG ONE
              </button>
              <button type="button" onClick={() => setOpen('import')} className={button}>
                IMPORT
              </button>
              <button type="button" onClick={() => void exportCsv()} disabled={!total && !filtered} className={button}>
                EXPORT CSV
              </button>
            </div>
          )}
        </div>

        {error && !list ? (
          <div className="mt-8 max-w-xl">
            <HudPanel label="OUTREACH://ERROR" status="NOT LOADED" tone="alert">
              <p role="alert" className="text-sm text-hud-red">
                {error}
              </p>
              <button type="button" onClick={() => void reload()} disabled={busy} className={button + ' mt-4'}>
                TRY AGAIN
              </button>
            </HudPanel>
          </div>
        ) : !list ? (
          <div className="mt-8 grid gap-panel lg:grid-cols-[340px_minmax(0,1fr)]" aria-busy="true" aria-label="Loading">
            <div className="h-80 animate-pulse border border-phosphor/10 bg-phosphor/[0.03] motion-reduce:animate-none" />
            <div className="h-80 animate-pulse border border-phosphor/10 bg-phosphor/[0.03] motion-reduce:animate-none" />
          </div>
        ) : !list.ready ? (
          <div className="mt-8 max-w-xl">
            <HudPanel label="OUTREACH://SETUP" status="NOT READY" tone="warn">
              <p className="text-sm leading-relaxed text-ink">
                The database update for this page is not applied yet. Run it on the server, then reload this page.
              </p>
            </HudPanel>
          </div>
        ) : (
          <div className="mt-8 grid items-start gap-panel lg:grid-cols-[340px_minmax(0,1fr)]">
            <aside className="min-w-0 space-y-panel" aria-label="Counters and follow-ups">
              {top?.stats && <Counters stats={top.stats} />}
              {top && <FollowUps due={top.entries} total={top.total} onAct={act} onOpen={setEditing} />}
            </aside>

            <div className="min-w-0 space-y-panel">
              {found && (
                <HudPanel label="OUTREACH://ALREADY LOGGED" status="NOT ADDED" tone="warn" bodyClassName="">
                  <div role="status" ref={foundNote} className="flex items-center justify-between gap-4 px-4 pt-4">
                    <p className="text-sm text-ink">
                      Already logged on {showDay(found.sent_at ?? found.created_at)}. Nothing was added.
                    </p>
                    <button type="button" onClick={() => setFound(null)} className={button}>
                      CLOSE
                    </button>
                  </div>
                  <ul className="@container">{row(found)}</ul>
                </HudPanel>
              )}
              <HudPanel
                label="OUTREACH://LOG"
                status={busy ? 'READING' : total ? `${shown} OF ${total}` : 'EMPTY'}
                tone={busy ? 'info' : 'idle'}
                bodyClassName=""
              >
                {!total && !filtered && !busy ? (
                  <div className="px-inset py-8">
                    <p className="text-base font-semibold text-white">Nothing is logged yet.</p>
                    <p className="mt-2 max-w-prose text-sm leading-relaxed text-dim">
                      Log the last message, mail or application you sent, or import the table you already keep. RADAR
                      tells you when the same person or job comes up again.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-3">
                      <button type="button" onClick={() => setOpen('new')} className={solid}>
                        LOG THE FIRST ONE
                      </button>
                      <button type="button" onClick={() => setOpen('import')} className={button}>
                        IMPORT A TABLE
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="@container">
                      <div className="grid grid-cols-2 gap-2 p-4 @md:grid-cols-3 @md:gap-3 @3xl:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                        <input
                          type="search"
                          value={q}
                          onChange={(e) => setFilter({ ...filter, q: e.target.value })}
                          aria-label="Search the log"
                          placeholder="Search a name, company or job"
                          className={field + ' col-span-2 @md:col-span-3 @3xl:col-span-1'}
                        />
                        <select
                          aria-label="Filter by kind"
                          value=""
                          onChange={(e) => add('kinds', e.target.value)}
                          className={field}
                        >
                          <option value="" disabled hidden>
                            Kind
                          </option>
                          {KINDS.map((k) => (
                            <option key={k} value={k} disabled={kinds.includes(k)}>
                              {KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Filter by status"
                          value=""
                          onChange={(e) => add('statuses', e.target.value)}
                          className={field}
                        >
                          <option value="" disabled hidden>
                            Status
                          </option>
                          {STATUSES.map((s) => (
                            <option key={s} value={s} disabled={statuses.includes(s)}>
                              {statusLabel(s)}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Sort"
                          value={sort}
                          onChange={(e) => setSort(e.target.value as typeof sort)}
                          className={field + ' col-span-2 @md:col-span-1'}
                        >
                          {Object.entries(SORTS).map(([k, name]) => (
                            <option key={k} value={k}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {filtered && (
                      <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
                        {chips.map(([key, value, name]) => (
                          <button
                            key={value}
                            type="button"
                            aria-label={'Remove the filter ' + name}
                            onClick={() =>
                              setFilter((f) => ({ ...f, [key]: (f[key] as string[]).filter((v) => v !== value) }))
                            }
                            className={button + ' gap-2 bg-phosphor/10'}
                          >
                            {name} <span aria-hidden="true">×</span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setFilter(NONE)}
                          className={button + ' border-transparent'}
                        >
                          CLEAR
                        </button>
                      </div>
                    )}
                    {error && (
                      <p role="alert" className="border-t border-phosphor/15 px-4 py-3 text-sm text-hud-red">
                        {error}
                      </p>
                    )}
                    {!total && !busy && (
                      <p className="border-t border-phosphor/15 px-4 py-6 text-sm text-dim">
                        No row matches. Change the search or clear the filters.
                      </p>
                    )}
                    <ul
                      aria-label="Outreach log"
                      aria-busy={busy}
                      className={
                        '@container divide-y divide-phosphor/10 border-t border-phosphor/15 transition-opacity motion-reduce:transition-none' +
                        (busy ? ' opacity-60' : '')
                      }
                    >
                      {list.entries.map(row)}
                    </ul>
                    {total > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-phosphor/15 px-4 py-3">
                        <p role="status" className="font-mono text-sm text-dim tabular-nums">
                          {shown} of {total}
                          {filtered ? ' that match' : ''}
                        </p>
                        {shown < total && (
                          <button type="button" disabled={busy} onClick={() => void loadList(shown)} className={button}>
                            LOAD MORE
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </HudPanel>
            </div>
          </div>
        )}
      </main>

      <Modal open={open === 'new'} onClose={() => setOpen(null)} label="OUTREACH://LOG ONE">
        <EntryForm key={logged} onSave={log} />
      </Modal>
      <Modal open={open === 'import'} onClose={() => setOpen(null)} label="OUTREACH://IMPORT" wide>
        <ImportLog
          ask={ask}
          onDone={(created, merged) => {
            setOpen(null);
            setNotice({ tone: 'ok', text: `${created} added, ${merged} already there.` });
            void reload();
          }}
        />
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} label="OUTREACH://DETAILS">
        {editing && (
          <EntryForm
            key={editing.id}
            entry={editing}
            onSave={async (change) => {
              if (Object.keys(change).length) {
                await patch(editing.id, change);
                setNotice({ tone: 'ok', text: 'Saved.' });
              }
              setEditing(null);
            }}
            onDelete={async () => {
              await ask('/' + editing.id, 'DELETE');
              setEditing(null);
              setFound(null);
              setNotice({ tone: 'ok', text: `${whoOf(editing)} is deleted.` });
              void reload();
            }}
          />
        )}
      </Modal>
      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}
