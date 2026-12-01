import Link from 'next/link';
import { ACCESS_LINKS, LEGAL_LINKS, SITE_LINKS } from '../links';
import ext from '../../../../extension/manifest.json';

const BOOT: [ok: boolean, step: string, result: string][] = [
  [true, 'power-on self test', 'pass'],
  [true, 'mounting careers pages', 'done'],
  [true, 'reading every opening', 'done'],
  [true, 'scoring against your profile', 'done'],
  [true, 'vault armed · 80%+ only', 'done'],
  [true, 'inbox watcher · next steps', 'live'],
  [false, 'next sweep', '6h'],
];

const label = 'mb-3 font-mono text-[11px] tracking-[0.35em] opacity-65';
const row =
  'flex h-[34px] items-center gap-4 px-3.5 font-bold tracking-[0.18em] text-phosphor transition-colors hover:bg-phosphor hover:text-black hover:[text-shadow:none]';

/** Footer look 1: a phosphor CRT showing RADAR's BIOS setup screen. */
export function BiosLook() {
  return (
    <div className="bg-[linear-gradient(180deg,#0b0f0b_0%,#050705_100%)] px-4 pb-4 pt-10 font-mono text-phosphor sm:px-8">
      <div className="mx-auto max-w-[1280px]">
        <div className="ft-crt relative overflow-hidden rounded-[26px]">
          <div className="ft-flicker ft-glow relative flex flex-col px-5 pt-6 sm:px-10">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b-[3px] border-double border-phosphor/55 pb-3 text-xs tracking-[0.2em] sm:text-[13px]">
              <span>
                <span className="font-extrabold">RADAR</span> BIOS SETUP UTILITY · v{ext.version}
              </span>
              <span className="text-phosphor-soft">[ ALL SYSTEMS NOMINAL ]</span>
            </div>

            <div className="grid gap-8 py-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_240px] lg:gap-9">
              <div>
                <p className={label}>BOOT LOG</p>
                <ul className="space-y-2.5 text-xs tracking-[0.04em] sm:text-[13px]">
                  {BOOT.map(([ok, step, result], i) => (
                    <li
                      key={step}
                      className="ft-boot flex items-baseline gap-2"
                      style={{ animationDelay: 0.2 + i * 0.5 + 's' }}
                    >
                      <span className={'shrink-0 whitespace-pre ' + (ok ? 'text-phosphor-soft' : 'text-hud-amber')}>
                        [ {ok ? 'OK' : '..'} ]
                      </span>
                      <span className="min-w-0">{step}</span>
                      <span aria-hidden="true" className="min-w-4 flex-1 border-b border-dotted border-phosphor/40" />
                      <span className="shrink-0">{result}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className={label}>MAIN MENU</p>
                <nav aria-label="Sitemap" className="relative border border-phosphor/35 text-sm">
                  {/* Walks the five rows; difference blending turns the row it covers black on green. */}
                  <div
                    aria-hidden="true"
                    className="ft-sel pointer-events-none absolute inset-x-0 top-0 h-[34px] bg-phosphor mix-blend-difference"
                  />
                  {SITE_LINKS.map((l, i) => (
                    <Link key={l.href} href={l.href} className={row}>
                      <span className="font-normal">F{i + 1}</span>
                      {l.label}
                    </Link>
                  ))}
                </nav>
                <p className={label + ' mt-5'}>ACCESS</p>
                <nav aria-label="Access" className="grid grid-cols-2 border border-dashed border-phosphor/30 text-xs">
                  {ACCESS_LINKS.map((l, i) => (
                    <Link key={l.href} href={l.href} className={row}>
                      <span className="font-normal">F{i + 6}</span>
                      {l.label === 'PREFERENCES' ? 'PREFS' : l.label}
                    </Link>
                  ))}
                </nav>
              </div>

              <div className="hidden sm:block">
                <p className={label}>SCANNER</p>
                <div className="flex flex-col items-center gap-4 border border-phosphor/35 p-4">
                  <div
                    aria-hidden="true"
                    className="relative size-40 overflow-hidden rounded-full border border-phosphor/60 bg-[radial-gradient(circle,rgb(var(--glow)/0.1),transparent_70%)]"
                  >
                    <div className="absolute inset-[17%] rounded-full border border-phosphor/30" />
                    <div className="absolute inset-[34%] rounded-full border border-phosphor/30" />
                    <div className="absolute inset-x-0 top-1/2 h-px bg-phosphor/25" />
                    <div className="absolute inset-y-0 left-1/2 w-px bg-phosphor/25" />
                    <div className="ft-spin absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,transparent_250deg,rgb(var(--glow)/0.25)_340deg,rgb(182_255_198/0.9)_359deg,transparent_360deg)]" />
                    <span className="absolute left-[67%] top-[27%] size-1.5 rounded-full bg-phosphor-soft shadow-[0_0_8px_var(--color-phosphor)]" />
                    <span className="absolute left-[30%] top-[62%] size-1 rounded-full bg-phosphor-soft shadow-[0_0_8px_var(--color-phosphor)]" />
                    <span className="absolute left-[71%] top-[71%] size-1 rounded-full bg-hud-amber shadow-[0_0_8px_var(--color-hud-amber)]" />
                  </div>
                  <div className="w-full">
                    <div className="flex justify-between text-[10px] tracking-[0.25em] opacity-70">
                      <span>SWEEP</span>
                      <span>ACTIVE</span>
                    </div>
                    <div className="mt-1.5 h-2.5 border border-phosphor/50 p-px">
                      <div className="ft-fill h-full bg-[repeating-linear-gradient(90deg,var(--color-phosphor)_0_6px,transparent_6px_8px)]" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <p className="mb-4 truncate text-sm tracking-[0.06em] sm:text-[15px]">
              <span className="text-phosphor-soft">root@radar</span>:<span className="opacity-70">~</span>${' '}
              <span className="ft-type">./apply --you-press-submit</span>
              <span className="caret-blink">█</span>
            </p>
            <div className="-mx-5 flex flex-col gap-1 bg-phosphor px-5 py-2 text-[10px] font-bold tracking-[0.2em] text-black [text-shadow:none] sm:-mx-10 sm:flex-row sm:justify-between sm:px-10 sm:text-[11px]">
              <span>
                ↑↓ SELECT · ⏎ OPEN ·{' '}
                {LEGAL_LINKS.map((l, i) => (
                  <span key={l.href}>
                    <Link href={l.href} className="underline underline-offset-2 hover:no-underline">
                      F{i + 10} {l.label}
                    </Link>
                    {' · '}
                  </span>
                ))}
                ESC EXIT
              </span>
              <span>© {new Date().getFullYear()} RADAR · JOB INTELLIGENCE ENGINE</span>
            </div>
          </div>
          <div aria-hidden="true" className="ft-scanlines pointer-events-none absolute inset-0" />
          <div aria-hidden="true" className="ft-band pointer-events-none absolute inset-x-0 top-0 h-40" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[26px] shadow-[inset_0_0_90px_rgb(0_0_0/0.85)]"
          />
        </div>
        <div className="mt-3 flex items-center justify-between px-4 text-[9px] tracking-[0.4em] text-[#4b5a4e]">
          <span>RADAR-TTY · PHOSPHOR P1</span>
          <span className="flex items-center gap-2.5">
            POWER
            <span className="ft-led size-2 rounded-full bg-phosphor shadow-[0_0_10px_var(--color-phosphor),0_0_20px_rgb(var(--glow)/0.6)]" />
          </span>
        </div>
      </div>
    </div>
  );
}
