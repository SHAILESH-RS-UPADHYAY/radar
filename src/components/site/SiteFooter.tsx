import Link from 'next/link';
import { RadarLogo } from '@/components/brand/RadarLogo';
import { SITE_LINKS } from './links';

const ACCESS = [
  { href: '/dashboard', label: 'DASHBOARD' },
  { href: '/settings', label: 'PREFERENCES' },
  { href: '/sign-in', label: 'LOG IN' },
  { href: '/sign-up', label: 'SIGN UP' },
];

const LEGAL = [
  { href: '/privacy', label: 'PRIVACY' },
  { href: '/terms', label: 'TERMS' },
];

const TELEMETRY = [
  'SWEEPING CAREERS PAGES',
  'GREENHOUSE · LEVER · ASHBY · WORKDAY · EIGHTFOLD',
  'EVERY 6 HOURS',
  'MATCHES SCORED AGAINST YOUR PROFILE',
  '80%+ DROPS INTO THE VAULT',
  'YOU PRESS SUBMIT. ALWAYS.',
];

export function SiteFooter() {
  const col = (dir: string, links: { href: string; label: string }[]) => (
    <div>
      <p className="mb-4 font-mono text-[11px] text-dim">
        <span className="text-phosphor">$</span> ls ~/{dir}
      </p>
      <ul className="space-y-1">
        {links.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              className="group relative flex items-center gap-2 overflow-hidden px-2 py-1 font-mono text-xs tracking-[0.2em] text-phosphor/70 transition-colors hover:text-black"
            >
              <span className="absolute inset-0 origin-left scale-x-0 bg-phosphor transition-transform duration-300 ease-out group-hover:scale-x-100" />
              <span className="relative text-dim transition-colors group-hover:text-black">
                <span className="group-hover:hidden">·</span>
                <span className="hidden group-hover:inline">▶</span>
              </span>
              <span className="relative">{l.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <footer className="relative overflow-hidden border-t border-phosphor/20 bg-black">
      {/* telemetry strip */}
      <div className="overflow-hidden border-b border-phosphor/10 bg-phosphor/[0.03] py-2">
        <div className="hud-marquee flex w-max gap-10 font-mono text-[10px] tracking-[0.3em] text-phosphor/60">
          {[...TELEMETRY, ...TELEMETRY].map((t, i) => (
            <span key={i} className="flex items-center gap-10">
              {t}
              <span className="text-phosphor">◆</span>
            </span>
          ))}
        </div>
      </div>

      {/* grid + radar glow */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgb(var(--glow)/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(var(--glow)/0.04)_1px,transparent_1px)] bg-[size:32px_32px] [mask-image:radial-gradient(ellipse_at_bottom,black,transparent_75%)]" />
      <div className="pointer-events-none absolute -bottom-64 left-1/2 size-[640px] -translate-x-1/2 rounded-full border border-phosphor/10">
        <div className="radar-sweep absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgb(var(--glow)/0.18),transparent_25%)]" />
        <div className="absolute inset-24 rounded-full border border-phosphor/10" />
        <div className="absolute inset-48 rounded-full border border-phosphor/10" />
      </div>

      <div className="relative mx-auto grid max-w-[1280px] gap-10 px-4 pt-14 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <RadarLogo tagline />
          <div className="mt-6 max-w-sm border border-phosphor/15 bg-black/70 font-mono text-[11px] leading-relaxed backdrop-blur">
            <div className="flex items-center gap-1.5 border-b border-phosphor/10 px-3 py-1.5">
              <span className="size-2 rounded-full bg-hud-red/70" />
              <span className="size-2 rounded-full bg-hud-amber/70" />
              <span className="size-2 rounded-full bg-phosphor/70" />
              <span className="ml-2 text-[10px] text-dim">radar --status</span>
            </div>
            <div className="space-y-1 p-3 text-dim">
              <p>
                <span className="text-phosphor">›</span> watches the careers pages you care about
              </p>
              <p>
                <span className="text-phosphor">›</span> reads every opening
              </p>
              <p>
                <span className="text-phosphor">›</span> drops the ones that fit into your Vault
              </p>
              <p className="pt-1 text-phosphor">
                <span className="mr-2 inline-block size-1.5 animate-pulse rounded-full bg-phosphor shadow-[0_0_8px_rgb(var(--glow))]" />
                ALL SYSTEMS NOMINAL<span className="caret-blink">_</span>
              </p>
            </div>
          </div>
        </div>
        {col('sitemap', SITE_LINKS)}
        {col('access', ACCESS)}
        {col('legal', LEGAL)}
      </div>

      {/* giant wordmark with scanline */}
      <div className="relative mx-auto mt-10 max-w-[1280px] overflow-hidden px-4 sm:px-6" aria-hidden>
        <p className="footer-word select-none text-center font-mono text-[22vw] font-black leading-[0.8] tracking-tighter lg:text-[260px]">
          RADAR
        </p>
        <span className="footer-scan pointer-events-none absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-transparent via-phosphor/10 to-transparent" />
      </div>

      <div className="relative border-t border-phosphor/10 bg-black/80">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 py-4 font-mono text-[10px] tracking-[0.2em] text-dim sm:flex-row sm:justify-between sm:px-6">
          <span>
            © {new Date().getFullYear()} RADAR <span className="text-phosphor/50">::</span> AI JOB INTELLIGENCE ENGINE
          </span>
          <span>
            BUILT ON <span className="text-phosphor/70">NEXT.JS · SUPABASE · CLERK</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
