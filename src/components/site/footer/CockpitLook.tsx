import Link from 'next/link';
import { ACCESS_LINKS, LEGAL_LINKS, SITE_LINKS } from '../links';

// Four turns of the compass (72px per label): the tape slides one turn, enough to fill wide screens seamlessly.
const HEADINGS = ['N', '030', '060', 'E', '120', '150', 'S', '210', '240', 'W', '300', '330'];
const TAPE = [...HEADINGS, ...HEADINGS, ...HEADINGS, ...HEADINGS];

const SYSTEMS: [name: string, state: string, seconds: number, amber?: boolean][] = [
  ['SCRAPER', 'ONLINE', 2.2],
  ['MATCHER', 'ONLINE', 3.1],
  ['VAULT 80%+', 'ARMED', 1.7],
  ['INBOX WATCH', 'LISTENING', 2.7, true],
];

// Targets on the scope (% of its face) and when the 3.6s beam crosses each: its bearing as a share of a turn.
const TARGETS = [
  { left: '70%', top: '21%', delay: '-3.25s' },
  { left: '80%', top: '62%', delay: '-2.49s' },
  { left: '42%', top: '83%', delay: '-1.66s' },
  { left: '19%', top: '56%', delay: '-1s' },
  { left: '31%', top: '26%', delay: '-0.39s' },
];

const SHORT: Record<string, string> = { ARCHITECTURE: 'ARCH', PREFERENCES: 'PREFS' };
const KEYS = [...SITE_LINKS, ...ACCESS_LINKS, ...LEGAL_LINKS, { href: '/', label: 'HOME' }];

const mono = 'font-mono tracking-[0.3em]';

/** Footer look 2: a fighter-jet HUD with a compass tape, live systems, a target scope and hardware keys. */
export function CockpitLook() {
  return (
    <div className="relative bg-[radial-gradient(ellipse_50%_70%_at_50%_45%,#061409_0%,#000_70%)] text-ink">
      <div
        className="relative h-10 overflow-hidden border-b border-phosphor/20 bg-[rgb(0_10_3/0.8)]"
        aria-hidden="true"
      >
        <div className="ft-tape absolute left-0 top-0 flex h-10 w-max bg-[repeating-linear-gradient(90deg,rgb(var(--glow)/0.5)_0_1px,transparent_1px_24px)] bg-[length:100%_8px] bg-bottom bg-repeat-x font-mono text-[10px] tracking-[0.15em] text-phosphor/75">
          {TAPE.map((h, i) => (
            <span key={i} className={'w-[72px] pt-2 ' + (h.length === 1 ? 'font-extrabold text-phosphor-soft' : '')}>
              {h}
            </span>
          ))}
        </div>
        <div className="absolute inset-y-0 left-0 w-40 bg-gradient-to-r from-black to-transparent" />
        <div className="absolute inset-y-0 right-0 w-40 bg-gradient-to-l from-black to-transparent" />
        <div className="absolute left-1/2 top-1.5 -translate-x-1/2 border border-phosphor bg-black px-2.5 py-0.5 font-mono text-[11px] font-extrabold tracking-[0.2em] text-phosphor shadow-[0_0_14px_rgb(var(--glow)/0.4)]">
          HDG ▼ TRACK
        </div>
      </div>

      <div className="mx-auto grid max-w-[1280px] items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,380px)] lg:gap-8">
        <div className="ft-cut-l bg-phosphor/35 p-px">
          <div className="ft-cut-l flex flex-col gap-5 bg-[linear-gradient(160deg,#07130a_0%,#020603_100%)] p-6">
            <div>
              <p className="font-mono text-2xl font-extrabold tracking-[0.3em] text-white">
                RAD<span className="text-phosphor">AR</span>
                <span className="caret-blink text-phosphor">_</span>
              </p>
              <p className="mt-1.5 font-mono text-[9px] tracking-[0.4em] text-phosphor/70">JOB INTELLIGENCE ENGINE</p>
            </div>
            <p className="text-[13px] leading-relaxed text-dim">
              Watches the careers pages you care about, reads every opening, and drops the ones that fit you into your
              Vault.
            </p>
            <ul className="space-y-3 font-mono text-[10px] tracking-[0.22em]">
              {SYSTEMS.map(([name, state, seconds, amber]) => {
                const tone = amber ? 'var(--color-hud-amber)' : 'var(--color-phosphor)';
                const seg = (c: string) => `repeating-linear-gradient(90deg, ${c} 0 14px, transparent 14px 18px)`;
                return (
                  <li key={name}>
                    <div className="flex justify-between text-dim">
                      <span>{name}</span>
                      <span style={{ color: tone }}>{state}</span>
                    </div>
                    <div
                      className="relative mt-1.5 h-2"
                      style={{ background: seg(amber ? 'rgb(250 204 21 / 0.14)' : 'rgb(var(--glow) / 0.14)') }}
                    >
                      <div
                        className="ft-lvl absolute inset-y-0 left-0"
                        style={{ background: seg(tone), animationDuration: seconds + 's' }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[400px] pb-8">
          <div className="relative aspect-square w-full" aria-hidden="true">
            <span className="absolute -left-3 -top-3 size-9 border-l-2 border-t-2 border-phosphor" />
            <span className="absolute -right-3 -top-3 size-9 border-r-2 border-t-2 border-phosphor" />
            <span className="absolute -bottom-3 -left-3 size-9 border-b-2 border-l-2 border-phosphor" />
            <span className="absolute -bottom-3 -right-3 size-9 border-b-2 border-r-2 border-phosphor" />
            <div className="ft-spin-rev absolute inset-0 rounded-full border border-dashed border-phosphor/35" />
            <div className="ft-ticks absolute inset-[1.5%] rounded-full" />
            <div className="ft-scope absolute inset-[5%] overflow-hidden rounded-full border border-phosphor/55">
              <div className="absolute inset-[16.7%] rounded-full border border-phosphor/20" />
              <div className="absolute inset-[33.3%] rounded-full border border-phosphor/20" />
              <div className="absolute inset-x-0 top-1/2 h-px bg-phosphor/15" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-phosphor/15" />
              <div className="ft-beam ft-spin absolute inset-0 rounded-full">
                <div className="ft-beam-edge absolute left-1/2 top-0 h-1/2 w-0.5 -translate-x-1/2" />
              </div>
              {TARGETS.map((t) => (
                <span key={t.left} className="ft-tgt" style={{ left: t.left, top: t.top, animationDelay: t.delay }} />
              ))}
              <div className="ft-scanlines absolute inset-0" />
              <span className="absolute left-1/2 top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e0ffe7] shadow-[0_0_14px_var(--color-phosphor),0_0_32px_var(--color-phosphor)]" />
            </div>
          </div>
          <p
            className={
              'absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-hud-amber ' + mono
            }
          >
            ◆ {TARGETS.length} TARGETS · <span className="ft-blink">TRACKING</span>
          </p>
        </div>

        <div className="ft-cut-r bg-phosphor/35 p-px">
          <div className="ft-cut-r flex flex-col gap-4 bg-[linear-gradient(200deg,#07130a_0%,#020603_100%)] p-5 sm:p-6">
            <p className={'flex justify-between text-[10px] text-dim ' + mono}>
              <span>COMMAND KEYS</span>
              <span className="text-phosphor">READY</span>
            </p>
            <nav aria-label="Footer" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {KEYS.map((k, i) => (
                <Link key={k.href} href={k.href} className={'ft-key' + (k.href === '/sign-up' ? ' ft-key-amber' : '')}>
                  <span className="ft-key-led" />
                  <span className="text-[9px] tracking-[0.25em] text-dim">F{i + 1}</span>
                  <span className="text-[11px] font-bold tracking-[0.16em]">{SHORT[k.label] ?? k.label}</span>
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-[1280px] items-center px-4 sm:px-6">
        <div aria-hidden="true" className="ft-hazard h-2.5 flex-1 opacity-85" />
        <span className={'px-4 text-center text-[10px] font-extrabold text-hud-amber sm:text-[11px] ' + mono}>
          YOU PRESS SUBMIT · ALWAYS
        </span>
        <div aria-hidden="true" className="ft-hazard h-2.5 flex-1 opacity-85" />
      </div>

      <div className="mt-6 border-t border-phosphor/10">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 py-4 font-mono text-[10px] tracking-[0.2em] text-dim sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            © {new Date().getFullYear()} RADAR <span className="text-phosphor/60">::</span> AI JOB INTELLIGENCE ENGINE
          </span>
          <span className="flex items-center gap-2 text-phosphor">
            <span className="ft-blink size-1.5 rounded-full bg-phosphor shadow-[0_0_8px_var(--color-phosphor)]" />
            ALL SYSTEMS NOMINAL
          </span>
          <span>
            BUILT ON <span className="text-phosphor/70">NEXT.JS · SUPABASE · CLERK</span>
          </span>
        </div>
      </div>
    </div>
  );
}
