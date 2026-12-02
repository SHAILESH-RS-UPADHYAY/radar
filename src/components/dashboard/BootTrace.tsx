'use client';

import { useEffect, useRef, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';

// While a dashboard tab loads, the request's path plays out one hop at a time: your session, the API route, the tables
// it reads, the gates and the ranking (the steps are what GET /api/dashboard does). Three loaders take turns, SCOPE
// every other time: SCOPE, BOOT LOG, SCOPE, GHOST CARDS, then round again, and every opening of the dashboard starts
// with SCOPE. On a real load the trace waits on the last server step until the data is in, then finishes fast and
// hands over, so it never ends early and never holds the page up. A tab whose cards are already in memory has nothing
// to wait for: the trace plays through at a quick, even pace (about a second) and the cards show.

export type BootTab = 'DISCOVERY' | 'VAULT' | 'OVERCLOCK' | 'OPS' | 'UPSKILL';
type Step = readonly [node: string, what: string, result: string];

const COMMON: readonly Step[] = [
  ['CLERK', 'session token verified', 'operator signed in'],
  ['EDGE → API', 'GET /api/dashboard', 'node runtime · Vercel'],
];

const PATH: Record<BootTab, readonly Step[]> = {
  DISCOVERY: [
    ['SUPABASE', 'match_scores ⋈ jobs ⋈ companies', 'status = new'],
    ['GATE', 'closed · stale >120d · applied', 'dropped'],
    ['CAP', 'two roles per company', 'strongest first'],
    ['RANK', '60% meaning + 40% skills', 'sorted'],
  ],
  VAULT: [
    ['SUPABASE', 'match_scores · status = saved', 'your vault'],
    ['VERIFY', 'apply links checked', 'dead postings retired'],
    ['RANK', 'auto-vault ≥ threshold', 'then your saves'],
  ],
  OVERCLOCK: [
    ['SUPABASE', 'matches 50–79 · tailored_resumes', 'near misses'],
    ['DIFF', 'missing skills vs the JD', 'gaps found'],
    ['QUEUE', 'resume rewrites', 'ready to run'],
  ],
  OPS: [
    ['SUPABASE', 'status = applied · stage', 'your pipeline'],
    ['GMAIL', 'recruiter replies', 'matched to applications'],
    ['TIMELINE', 'applied date · time', 'next step'],
  ],
  UPSKILL: [
    ['SUPABASE', 'missing_skills across matches', 'collected'],
    ['COUNT', 'skills blocking the most jobs', 'ranked'],
    ['PLAN', 'what to learn first', 'drafted'],
  ],
};

const RENDER: Step = ['RENDER', 'cards hydrated', 'on your screen'];

/** Tick labels under the scope: six letters at most, so seven of them fit a phone. */
const SHORT: Record<string, string> = { 'EDGE → API': 'EDGE', SUPABASE: 'DB', RENDER: 'DRAW', TIMELINE: 'TIME' };

const TURNS = ['scope', 'log', 'scope', 'ghost'] as const;
export type Loader = (typeof TURNS)[number];

/** The loader a load gets. The dashboard counts its loads from 0, the one it opens with. */
export const loaderFor = (turn: number): Loader => TURNS[((turn % TURNS.length) + TURNS.length) % TURNS.length];

const HOP_MS = 520; // one step every 520 ms while the request is out
const RUSH_MS = 70; // the steps still left once the data is in
const QUICK_MS = 110; // every step, when the data was in from the start
const HOLD_MS = 250; // how long the finished state shows before the page takes over

// Three traces for the scope, from noise to a clean signal. Integer noise (Park and Miller) keeps them the same on the
// server and in every browser.
const WAVES = [
  [34, 18],
  [12, 38],
  [0, 56],
].map(([noise, amp]) => {
  let seed = 7 + amp;
  let d = '';
  for (let k = 0; k <= 120; k++) {
    seed = (seed * 16807) % 2147483647;
    const y = 100 - amp * Math.sin((k / 120) * Math.PI * 6) - noise * (seed / 2147483647 - 0.5) * 2;
    d += (k ? 'L' : 'M') + ((k / 120) * 400).toFixed(1) + ' ' + y.toFixed(1);
  }
  return d;
});

type Trace = { tab: BootTab; steps: readonly Step[]; at: number; ms: number; finished: boolean };

/** Step `at` is in flight and the ones before it are done; `finished` once every step is done. */
function useTrace(count: number, done: boolean, onFinish: () => void) {
  const [quick] = useState(done);
  const [at, setAt] = useState(0);
  const [finished, setFinished] = useState(false);
  const [ms, setMs] = useState(0);
  const stopped = useRef(false);

  useEffect(() => {
    const t0 = performance.now();
    const id = setInterval(() => {
      if (!stopped.current) setMs(Math.round(performance.now() - t0));
    }, 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (finished || (!done && at >= count - 2)) return;
    const id = setTimeout(
      () => {
        if (at < count - 1) setAt(at + 1);
        else {
          stopped.current = true;
          setFinished(true);
        }
      },
      quick ? QUICK_MS : done ? RUSH_MS : HOP_MS,
    );
    return () => clearTimeout(id);
  }, [at, done, finished, count, quick]);

  useEffect(() => {
    if (!finished) return;
    const id = setTimeout(onFinish, HOLD_MS);
    return () => clearTimeout(id);
  }, [finished, onFinish]);

  return { at, ms, finished };
}

const state = (t: Trace, i: number) => (t.finished || i < t.at ? 'done' : i === t.at ? 'now' : 'wait');
const seconds = (ms: number) => (ms / 1000).toFixed(2);

export function BootTrace({
  tab,
  turn,
  done,
  onFinish,
}: {
  tab: BootTab;
  /** Which load this is since the dashboard opened: picks the loader. */
  turn: number;
  /** The data is in: the trace finishes its steps, then calls onFinish. True from the start means a quick replay. */
  done: boolean;
  onFinish: () => void;
}) {
  const steps = [...COMMON, ...PATH[tab], RENDER];
  const trace: Trace = { tab, steps, ...useTrace(steps.length, done, onFinish) };
  const kind = loaderFor(turn);
  return (
    <div className="bt pointer-events-none relative select-none" role="status" aria-busy={!trace.finished}>
      <style>{CSS}</style>
      <span className="sr-only">Loading {tab.toLowerCase()}</span>
      <div aria-hidden="true">
        {kind === 'scope' ? <Scope {...trace} /> : kind === 'log' ? <BootLog {...trace} /> : <Ghost {...trace} />}
      </div>
    </div>
  );
}

/** SCOPE: an oscilloscope locks onto the signal while the readouts count the hops. */
function Scope(t: Trace) {
  const n = t.steps.length;
  const cur = t.steps[Math.min(t.at, n - 1)];
  // Noise while the request sets out, a rough wave while the server works, a clean lock once the data is in.
  const phase = t.finished || t.at >= n - 1 ? 2 : t.at >= 2 ? 1 : 0;
  const lock = t.finished ? 100 : Math.round(((t.at + 0.5) / n) * 100);
  const readouts = [
    ['STAGE', cur[0]],
    ['HOPS', (t.finished ? n : t.at + 1) + '/' + n],
    ['ELAPSED', seconds(t.ms) + 's'],
    ['LOCK', lock + '%'],
  ];
  return (
    <div className="mx-auto w-full max-w-[760px]">
      <HudPanel
        label={'SCOPE://' + t.tab}
        status={t.finished ? 'LOCKED' : 'ACQUIRING'}
        tone={t.finished ? 'ok' : 'warn'}
        bodyClassName="p-3 sm:p-4"
      >
        {/* The screen is an instrument: it keeps RADAR's phosphor in every look. */}
        <div className="radar-native relative h-[200px] overflow-hidden border border-phosphor/30 bg-[radial-gradient(ellipse_at_center,rgb(0_42_15/0.92),rgb(0_6_2/0.97))] sm:h-[250px]">
          <div className="bt-grat absolute inset-0" />
          <div className="absolute inset-x-0 top-1/2 h-px bg-phosphor/25" />
          <div className="absolute inset-y-0 left-1/2 w-px bg-phosphor/25" />
          <svg className="bt-wave absolute inset-0 h-full w-full" viewBox="0 0 400 200" preserveAspectRatio="none">
            {WAVES.map((d, i) => (
              <g key={i} style={{ opacity: i === phase ? 1 : 0 }}>
                <path d={d} className="bt-ghost" suppressHydrationWarning />
                <path d={d} pathLength={1} className="bt-run" suppressHydrationWarning />
              </g>
            ))}
          </svg>
        </div>
        <p className="mt-3 truncate font-mono text-[12px] text-ink/85">
          <b className="tracking-[0.14em] text-phosphor">{cur[0]}</b> · {t.finished ? cur[2] : cur[1]}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {readouts.map(([k, v]) => (
            <div key={k} className="border border-phosphor/20 bg-phosphor/[0.04] px-3 py-2.5 font-mono">
              <p className="text-[11px] tracking-[0.18em] text-dim">{k}</p>
              <p className="mt-1.5 truncate text-[17px] font-bold tabular-nums text-phosphor">{v}</p>
            </div>
          ))}
        </div>
        <ol className="relative mt-5 grid font-mono" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {t.steps.map(([node], i) => {
            const s = state(t, i);
            return (
              <li
                key={node + i}
                className={
                  'relative flex flex-col items-center gap-2 text-[10px] tracking-[0.06em] ' +
                  (s === 'done' ? 'text-phosphor/80' : s === 'now' ? 'text-ink' : 'text-ink/30')
                }
              >
                {/* The rail between this tick and the next one. */}
                {i < n - 1 && (
                  <span
                    className={
                      'absolute left-1/2 top-[4px] h-px w-full ' + (s === 'done' ? 'bg-phosphor/60' : 'bg-phosphor/20')
                    }
                  />
                )}
                <i
                  className={
                    'relative h-[9px] w-[9px] rounded-full border-[1.5px] ' +
                    (s === 'done'
                      ? 'border-phosphor bg-phosphor shadow-[0_0_8px_rgb(var(--glow)/0.7)]'
                      : s === 'now'
                        ? 'bt-pulse border-hud-amber bg-void shadow-[0_0_10px_rgb(250_204_21/0.7)]'
                        : 'border-phosphor/35 bg-void')
                  }
                />
                {SHORT[node] ?? node}
              </li>
            );
          })}
        </ol>
      </HudPanel>
    </div>
  );
}

/** BOOT LOG: a terminal prints each hop with [ OK ] as it lands. */
function BootLog(t: Trace) {
  const n = t.steps.length;
  const pct = t.finished ? 100 : Math.round((t.at / n) * 100);
  const cells = Math.round((pct / 100) * 22);
  const prompt = (
    <>
      <span className="text-phosphor">root@radar</span>
      <span className="text-dim">:~#</span>
    </>
  );
  return (
    <div className="mx-auto w-full max-w-[760px]">
      {/* A terminal stays a terminal in every look, like the briefing. */}
      <div className="radar-native">
        <HudPanel label={'TTY://' + t.tab} status={'T+' + seconds(t.ms) + 's'} bodyClassName="p-3 sm:p-4">
          <div className="min-h-[340px] whitespace-pre-wrap font-mono text-[11.5px] leading-[1.7] text-ink sm:text-[13px]">
            <p>
              {prompt} radar fetch --tab {t.tab.toLowerCase()}
            </p>
            {t.steps.map(([node, what, result], i) => {
              const s = state(t, i);
              if (s === 'wait') return null;
              return (
                <div key={node + i} className="bt-rise">
                  <p>
                    {s === 'done' ? (
                      <span className="text-phosphor">[ OK ]</span>
                    ) : (
                      <span className="text-hud-amber">
                        [ <i className="bt-spin not-italic" />
                        {'  ]'}
                      </span>
                    )}
                    <b className="text-ink">{' ' + node.padEnd(11)}</b>
                    {s === 'done' && <span className="text-phosphor/65">{result}</span>}
                  </p>
                  <p className={'text-ink/55' + (s === 'now' ? ' bt-type' : '')}>{'       └ ' + what}</p>
                </div>
              );
            })}
            <p className="mt-3 text-phosphor">
              [{'█'.repeat(cells) + '░'.repeat(22 - cells)}] {String(pct).padStart(3)}%
            </p>
            {t.finished && (
              <p className="text-phosphor">
                ✓ {n}/{n} hops in {seconds(t.ms)}s · cards on your screen
              </p>
            )}
            <p>
              {prompt} <span className="bt-cursor" />
            </p>
          </div>
        </HudPanel>
      </div>
    </div>
  );
}

/** GHOST CARDS: the page's own shape shows at once while a scan line passes over it. */
function Ghost(t: Trace) {
  const n = t.steps.length;
  const node = t.steps[Math.min(t.at, n - 1)][0];
  const sk = (className: string, width: string) => <span className={'bt-sk ' + className} style={{ width }} />;
  return (
    <div className="bt-fade relative h-[72vh] min-h-[460px] overflow-hidden">
      <div className="hud-panel mb-6 flex items-center gap-2.5 border border-phosphor/40 bg-black/70 px-3 py-2.5 font-mono text-[11px] tracking-[0.12em]">
        <span
          className={
            'h-1.5 w-1.5 shrink-0 rounded-full ' +
            (t.finished ? 'bg-phosphor shadow-[0_0_8px_rgb(var(--glow)/0.8)]' : 'bt-pulse bg-hud-amber')
          }
        />
        <span className="truncate text-phosphor">
          {t.finished ? `READY ${n}/${n} · cards on your screen` : `SYNCING ${t.at + 1}/${n} · ${node}`}
        </span>
        <span className="ml-auto shrink-0 tabular-nums text-dim">T+{seconds(t.ms)}s</span>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-8">
        <div className="grid gap-6">
          {[96, 64].map((w) => (
            <div key={w} className="hud-panel border border-phosphor/20 bg-black/65">
              <div className="flex items-center justify-between border-b border-phosphor/15 px-4 py-3">
                {sk('h-2.5', '72px')}
                {sk('h-2.5', w + 'px')}
              </div>
              <div className="grid grid-cols-3 lg:grid-cols-1">
                {[70, 86, 62].map((x) => (
                  <div key={x} className="flex flex-col gap-3 px-3 py-4 lg:flex-row lg:items-center lg:justify-between">
                    {sk('h-2.5', x + '%')}
                    {sk('h-5', '32px')}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="grid gap-5">
          {[78, 64, 84].map((w) => (
            <div key={w} className="hud-panel border border-phosphor/15 bg-black/70 p-5 sm:p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex gap-2">
                    {sk('h-5', '84px')}
                    {sk('h-5', '60px')}
                  </div>
                  {sk('mt-4 h-4', w + '%')}
                  {sk('mt-3 h-2.5', w / 2 + 10 + '%')}
                  <div className="mt-4 flex flex-wrap gap-2">
                    {[56, 72, 44, 64].map((c) => (
                      <span key={c}>{sk('h-6', c + 'px')}</span>
                    ))}
                  </div>
                  {sk('mt-4 h-2.5', '100%')}
                  {sk('mt-2 h-2.5', '82%')}
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-44">
                  {sk('h-7', '100%')}
                  {sk('h-10', '100%')}
                  {sk('h-10', '100%')}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <i className="bt-beam" />
    </div>
  );
}

const CSS = `
.bt{animation:bt-in .3s ease both}
.bt-grat{background-image:linear-gradient(rgb(var(--glow)/.09) 1px,transparent 1px),linear-gradient(90deg,rgb(var(--glow)/.09) 1px,transparent 1px);background-size:10% 12.5%}
.bt-wave{filter:drop-shadow(0 0 4px rgb(var(--glow)/.8))}
.bt-wave g{transition:opacity .3s}
.bt-ghost{fill:none;stroke:rgb(var(--glow)/.28);stroke-width:1.2}
.bt-run{fill:none;stroke:var(--color-phosphor-soft);stroke-width:2;stroke-linecap:round;stroke-dasharray:.18 .82;stroke-dashoffset:1;animation:bt-trace 1.1s linear infinite}
.bt-pulse{animation:bt-pulse .6s ease-in-out infinite}
.bt-rise{animation:bt-rise .2s ease-out}
.bt-spin::after{content:'|';animation:bt-spin .48s steps(1) infinite}
.bt-type{clip-path:inset(0 100% 0 0);animation:bt-type .46s steps(26) forwards}
.bt-cursor{display:inline-block;width:.62em;height:1.15em;vertical-align:-3px;background:var(--color-phosphor);box-shadow:0 0 8px rgb(var(--glow)/.7);animation:bt-blink 1s steps(2) infinite}
.bt-sk{display:block;max-width:100%;background:linear-gradient(90deg,rgb(var(--glow)/.06) 0,rgb(var(--glow)/.16) 45%,rgb(var(--glow)/.06) 90%);background-size:300% 100%;animation:bt-shim 1.5s linear infinite}
.bt-fade{-webkit-mask-image:linear-gradient(#000 78%,transparent);mask-image:linear-gradient(#000 78%,transparent)}
.bt-beam{position:absolute;inset:0;z-index:2;pointer-events:none;background:linear-gradient(transparent calc(100% - 140px),rgb(var(--glow)/.09));animation:bt-beam 2.6s cubic-bezier(.45,0,.55,1) infinite}
.bt-beam::after{content:'';position:absolute;inset-inline:0;bottom:0;height:2px;background:var(--color-phosphor);box-shadow:0 0 14px 2px rgb(var(--glow)/.7)}
@keyframes bt-in{from{opacity:0}}
@keyframes bt-trace{to{stroke-dashoffset:0}}
@keyframes bt-pulse{50%{opacity:.35}}
@keyframes bt-rise{from{opacity:0;transform:translateY(4px)}}
@keyframes bt-spin{0%{content:'|'}25%{content:'/'}50%{content:'-'}75%{content:'\\\\'}}
@keyframes bt-type{to{clip-path:inset(0 0 0 0)}}
@keyframes bt-blink{50%{opacity:0}}
@keyframes bt-shim{from{background-position:100% 0}to{background-position:-60% 0}}
@keyframes bt-beam{from{transform:translateY(-100%)}to{transform:translateY(0)}}
@media (prefers-reduced-motion: reduce){
  .bt,.bt *,.bt *::after{animation:none!important;transition:none!important}
  .bt-beam{display:none}
  .bt-run{stroke-dasharray:none}
  .bt-type{clip-path:none}
}
`;
