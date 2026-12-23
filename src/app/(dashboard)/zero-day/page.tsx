'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { RadarLogo } from '@/components/hud/RadarLogo';
import { HudPanel, SignalTrace, StatusLight } from '@/components/hud/Hud';
import { Toast, type Notice } from '@/components/hud/Toast';
import { NeedsYou, QueueBoard } from '@/components/autopilot/Board';
import { Loadout } from '@/components/autopilot/Loadout';
import { useRunner, type QueueRow } from '@/components/autopilot/useRunner';
import { useApi } from '@/lib/hooks/use-api';
import { autopilotExtension, useExtension } from '@/lib/integrations/extension';
import { CONSENTS, type AutopilotSettings } from '@/lib/autopilot/autopilot';
import { isAnywhere } from '@/lib/geo/city-companies';
import { ModeBanner } from '@/components/autopilot/ModeBanner';

interface Today {
  settings: AutopilotSettings;
  cities: string[];
  /** Your Vault bar: at or above it a job is the Vault's, under it OVERCLOCK's. */
  bar: number;
  day: string;
  queue: QueueRow[];
  supply: Record<string, { open: number; today: number; week: number }>;
}

const CONSENT_LABEL: Record<(typeof CONSENTS)[number], string> = {
  privacy: 'Privacy notice / data processing',
  accurate: '"My information is accurate"',
  talent_pool: 'Keep me in the talent pool',
  other: 'Any other consent ("I agree", "I acknowledge")',
};
const field =
  'w-full border border-phosphor/25 bg-black px-3 py-2 font-mono text-sm text-phosphor outline-none focus:border-phosphor';
const label = 'mb-1 block font-mono text-label tracking-label text-dim';

export default function AutopilotPage() {
  const api = useApi();
  const extension = useExtension();
  const [today, setToday] = useState<Today | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const runner = useRunner(api, today?.queue ?? [], today?.settings ?? null, today?.bar ?? 80);

  const load = useCallback(
    async (build: boolean, refresh = false) => {
      const res = await api('/api/autopilot' + (refresh ? '?refresh=1' : ''), { method: build ? 'POST' : 'GET' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setError(d.error || 'HTTP ' + res.status);
      setError('');
      setToday(d as Today);
      return d as Today;
    },
    [api],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads today's queue from the server
    void load(false);
  }, [load]);

  // One PATCH at a time: the server merges each into what it read, so two in flight could undo each other.
  // ponytail: covers this page only; two open ZERO-DAY tabs can still race (an atomic jsonb merge would fix that).
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const save = async (change: Partial<AutopilotSettings>) => {
    if (!today) return;
    const next = { ...today.settings, ...change };
    setToday((t) => (t ? { ...t, settings: { ...t.settings, ...change } } : t));
    const sent = saving.current
      .catch(() => null)
      .then(() =>
        api('/api/autopilot', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ settings: change }),
        }),
      );
    saving.current = sent;
    const res = await sent.catch(() => null);
    if (!res?.ok) return setNotice({ tone: 'alert', text: 'Could not save that setting.' });
    autopilotExtension.schedule(next.enabled, next.schedule);
  };
  // A drag or a run of taps changes a count many times: the screen follows each one, the server gets the last.
  const pending = useRef<Partial<AutopilotSettings>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveSoon = (change: Partial<AutopilotSettings>) => {
    setToday((t) => (t ? { ...t, settings: { ...t.settings, ...change } } : t));
    pending.current = { ...pending.current, ...change };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const all = pending.current;
      pending.current = {};
      void save(all);
    }, 400);
  };

  const start = async () => {
    if (!extension)
      return setNotice({ tone: 'alert', text: 'Install the RADAR extension first (Settings → Application Kit).' });
    const d = today?.queue.length ? today : await load(true);
    if (!d?.queue.length) return setNotice({ tone: 'info', text: 'No eligible jobs in your cities today.' });
    runner.start();
  };

  // The daily alarm opens this page with ?autostart=1.
  useEffect(() => {
    if (today?.settings.enabled && extension && new URLSearchParams(location.search).get('autostart') === '1') {
      history.replaceState(null, '', '/zero-day');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the alarm's autostart: one run when the page opens
      void start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when settings and the extension are known
  }, [!!today, extension]);

  const rows = runner.view;
  const count = (...s: QueueRow['status'][]) => rows.filter((r) => s.includes(r.status)).length;
  const s = today?.settings;
  // "Anywhere" in the cities ZERO-DAY uses means every place counts: the remote and India-only switches add nothing.
  const anywhere = !!s && (s.cities.length ? s.cities : (today?.cities ?? [])).some(isAnywhere);

  return (
    <div className="relative min-h-screen bg-void">
      <div className="hud-grid pointer-events-none fixed inset-0" aria-hidden="true" />
      <header className="sticky top-0 z-40 border-b border-phosphor/15 bg-black/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/" aria-label="RADAR home">
            <RadarLogo />
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="border border-phosphor/30 px-3 py-2 font-mono text-label font-bold tracking-label text-phosphor hover:bg-phosphor/10"
            >
              DASHBOARD
            </Link>
            <UserButton
              appearance={{ elements: { userButtonAvatarBox: 'h-8 w-8 rounded-none border border-phosphor/40' } }}
            />
          </div>
        </div>
      </header>

      <main className="relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10">
        <p className="font-mono text-label tracking-label text-phosphor-mid">{'// ZERO-DAY'}</p>
        <div className="mt-2 flex items-baseline gap-4">
          <h1 className="font-mono text-3xl font-bold tracking-tight text-white sm:text-4xl">
            ZERO-DAY<span className="caret-blink text-phosphor">_</span>
          </h1>
          <SignalTrace />
        </div>
        {s && <ModeBanner dryRun={s.dryRun} />}

        {error ? (
          <div className="mt-8 max-w-xl">
            <HudPanel label="ZERO-DAY://ERROR" status="OFFLINE" tone="alert">
              <p className="text-sm text-hud-red">{error}</p>
            </HudPanel>
          </div>
        ) : !today || !s ? (
          <div className="mt-8 h-64 animate-pulse border border-phosphor/10 bg-phosphor/[0.03]" aria-busy="true" />
        ) : (
          <div className="mt-8 grid items-start gap-panel lg:grid-cols-[340px_minmax(0,1fr)]">
            <aside className="custom-scrollbar min-w-0 space-y-panel lg:sticky lg:top-21 lg:-m-3 lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-3">
              <HudPanel
                label="ZERO-DAY://CONTROL"
                status={runner.running ? 'RUNNING' : 'IDLE'}
                tone={runner.running ? 'ok' : 'idle'}
              >
                {!extension && (
                  <p className="mb-4 text-sm text-hud-amber">
                    The RADAR extension is not connected: install or reload it.
                  </p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void start()}
                    disabled={runner.running}
                    className="bg-phosphor py-2.5 font-mono text-label font-bold tracking-label text-black hover:bg-phosphor-hi disabled:opacity-40"
                  >
                    START
                  </button>
                  <button
                    type="button"
                    onClick={runner.pause}
                    disabled={!runner.running}
                    className="border border-phosphor/40 py-2.5 font-mono text-label font-bold tracking-label text-phosphor disabled:opacity-40"
                  >
                    PAUSE
                  </button>
                  <button
                    type="button"
                    onClick={runner.kill}
                    className="border border-hud-red/60 py-2.5 font-mono text-label font-bold tracking-label text-hud-red hover:bg-hud-red/10"
                  >
                    KILL
                  </button>
                </div>
                <button
                  type="button"
                  disabled={runner.running || refreshing}
                  onClick={async () => {
                    setRefreshing(true);
                    const d = await load(true, true);
                    setRefreshing(false);
                    if (d) setNotice({ tone: 'ok', text: `Queue refreshed · ${d.queue.length} jobs for today.` });
                  }}
                  title="Pick again from what is eligible now. Jobs already started today keep their place."
                  className="mt-2 w-full border border-phosphor/30 py-2 font-mono text-label font-bold tracking-label text-phosphor-low transition-colors hover:bg-phosphor/10 disabled:opacity-40"
                >
                  {refreshing ? 'REFRESHING' : '↻ REFRESH QUEUE'}
                </button>
                <button
                  type="button"
                  onClick={() => void save({ dryRun: !s.dryRun })}
                  className={
                    'mt-4 flex w-full items-center justify-between border px-3 py-2 font-mono text-label tracking-label transition-colors ' +
                    (s.dryRun
                      ? 'border-hud-amber/40 text-hud-amber hover:bg-hud-amber/10'
                      : 'border-hud-red/60 text-hud-red hover:bg-hud-red/10')
                  }
                >
                  {s.dryRun ? 'DRY RUN' : 'LIVE FIRE'}
                  <span>{s.dryRun ? 'ON · TAP FOR LIVE' : 'SUBMITS · 5 s COUNTDOWN'}</span>
                </button>

                <div className="mt-5">
                  <Loadout settings={s} rows={rows} bar={today.bar} onChange={saveSoon} />
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <label>
                    <span className={label}>TABS AT ONCE</span>
                    <input
                      type="number"
                      min={1}
                      max={3}
                      value={s.concurrency}
                      onChange={(e) => void save({ concurrency: Number(e.target.value) })}
                      className={field}
                    />
                  </label>
                  <label>
                    <span className={label}>PER COMPANY</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={s.perCompany}
                      onChange={(e) => void save({ perCompany: Number(e.target.value) })}
                      className={field}
                    />
                  </label>
                  <label>
                    <span className={label}>DAILY AT</span>
                    <input
                      type="time"
                      value={s.schedule}
                      onChange={(e) => void save({ schedule: e.target.value })}
                      className={field}
                    />
                  </label>
                </div>
                <label className="mt-3 block">
                  <span className={label}>CITIES (EMPTY = YOUR PROFILE&apos;S)</span>
                  <input
                    defaultValue={s.cities.join(', ')}
                    placeholder={today.cities.join(', ')}
                    onBlur={(e) =>
                      void save({
                        cities: e.target.value
                          .split(',')
                          .map((c) => c.trim())
                          .filter(Boolean),
                      })
                    }
                    className={field}
                  />
                </label>
                {(
                  [
                    ['enabled', 'Open ZERO-DAY daily at that time'],
                    ['remote', 'Include remote roles'],
                    ['countryOnly', 'Include "India"-only postings'],
                  ] as const
                ).map(([k, text]) => {
                  const moot = anywhere && k !== 'enabled';
                  return (
                    <label
                      key={k}
                      title={moot ? 'ANYWHERE is in your cities, so every place already counts' : undefined}
                      className={
                        'mt-2 flex items-center gap-2 py-1 font-mono text-label ' +
                        (moot ? 'cursor-not-allowed text-dim' : 'cursor-pointer text-phosphor-low')
                      }
                    >
                      <input
                        type="checkbox"
                        checked={moot || s[k]}
                        disabled={moot}
                        onChange={(e) => void save({ [k]: e.target.checked })}
                        className="accent-phosphor"
                      />
                      {text}
                    </label>
                  );
                })}
                {anywhere && (
                  <p className="mt-2 font-mono text-label leading-relaxed text-hud-cyan">
                    ANYWHERE is in your cities: every place counts, remote and India-only roles included. Name cities
                    above to narrow it.
                  </p>
                )}
                <p className={label + ' mt-5'}>CONSENTS YOU PRE-APPROVE (ARBITRATION: NEVER)</p>
                {CONSENTS.map((c) => (
                  <label
                    key={c}
                    className="mt-1 flex cursor-pointer items-center gap-2 py-1 font-mono text-sm text-phosphor-low"
                  >
                    <input
                      type="checkbox"
                      checked={s.consents.includes(c)}
                      onChange={(e) =>
                        void save({
                          consents: e.target.checked ? [...s.consents, c] : s.consents.filter((x) => x !== c),
                        })
                      }
                      className="accent-phosphor"
                    />
                    {CONSENT_LABEL[c]}
                  </label>
                ))}
              </HudPanel>

              <HudPanel label="SUPPLY://CITIES" status={today.day}>
                {Object.keys(today.supply).length ? (
                  <ul className="space-y-1.5 font-mono text-label">
                    {Object.entries(today.supply).map(([city, n]) => (
                      <li key={city} className="flex justify-between gap-3">
                        <span className="text-phosphor">{city.toUpperCase()}</span>
                        <span className="text-dim">
                          {n.today} today · {n.week} this week · {n.open} open
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="font-mono text-sm text-dim">No eligible jobs in your cities right now.</p>
                )}
              </HudPanel>
            </aside>

            <div className="min-w-0 space-y-panel">
              {/* On a phone the five boxes sit two above three, so none is left alone in a row of its own. */}
              <div className="grid grid-cols-6 gap-3 sm:grid-cols-5">
                {(
                  [
                    ['READY · DRY', count('ready'), 'text-phosphor'],
                    ['FILLING', count('filling'), 'text-hud-cyan'],
                    ['NEEDS YOU', count('needs_you', 'failed'), 'text-hud-amber'],
                    ['QUEUED', count('queued'), 'text-dim'],
                    ['SENT', count('submitted'), 'text-phosphor'],
                  ] as const
                ).map(([k, v, tone], i) => (
                  <div
                    key={k}
                    className={
                      'border border-phosphor/20 bg-black/70 px-3 py-2.5 sm:col-span-1 ' +
                      (i < 2 ? 'col-span-3' : 'col-span-2')
                    }
                  >
                    <p className="font-mono text-label tracking-label text-dim">{k}</p>
                    <p className={'font-mono text-2xl font-bold ' + tone}>{v}</p>
                  </div>
                ))}
              </div>
              <div className="flex">
                <StatusLight tone={runner.running ? 'ok' : 'idle'} pulse={runner.running}>
                  {runner.running
                    ? s.dryRun
                      ? 'ZERO-DAY IS FILLING FORMS · DRY RUN'
                      : 'ZERO-DAY IS LIVE · SUBMITTING'
                    : 'ZERO-DAY IS IDLE'}
                </StatusLight>
              </div>
              <NeedsYou
                rows={rows}
                onSent={(r) => runner.mark(r, 'submitted')}
                onSkip={(r) => {
                  runner.mark(r, 'skipped');
                  autopilotExtension.close(r.match_id);
                }}
              />
              <QueueBoard rows={rows} bar={today.bar} />
            </div>
          </div>
        )}
      </main>
      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}
