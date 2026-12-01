import Link from 'next/link';
import { ACCESS_LINKS, LEGAL_LINKS, SITE_LINKS } from '../links';
import { FooterChip } from './FooterChip';

// The board, on a 1280×480 grid that scales with the page from 1024px up. The chip is drawn at 4/3 scale
// (320px) from (480, 63.33): its body spans x 507..773, y 90..357, and its side leads land on y = 110 + 20k,
// so the left traces leave from 150..310 and the right ones from 130..330.
const LEFT = [
  { d: 'M507 150 H440 L380 90 H300', y: 90 },
  { d: 'M507 190 H440 L410 160 H300', y: 160 },
  { d: 'M507 230 H300', y: 230 },
  { d: 'M507 270 H440 L410 300 H300', y: 300 },
  { d: 'M507 310 H440 L380 370 H300', y: 370 },
];
const RIGHT = [
  { d: 'M773 130 H840 L900 70 H980', y: 70 },
  { d: 'M773 170 H840 L880 130 H980', y: 130 },
  { d: 'M773 210 H840 L860 190 H980', y: 190 },
  { d: 'M773 250 H980', y: 250 },
  { d: 'M773 290 H840 L880 330 H980', y: 330 },
  { d: 'M773 330 H840 L900 390 H980', y: 390 },
];
// Off-board traces from the chip's top and bottom leads (decoration only).
const STUBS = [
  'M560 90 V50 L520 10 V0',
  'M640 90 V0',
  'M720 90 V40 L760 0 H900',
  'M560 357 V400 L520 440 V480',
  'M640 357 V480',
  'M720 357 V400 L760 440 V480',
];
const FLOW_DELAYS = ['-0.2s', '-1.1s', '-1.9s', '-0.7s', '-2.3s', '-1.5s', '-0.4s', '-2s', '-1.2s', '-0.1s', '-1.7s'];

const GROUPS = [
  { title: 'SITEMAP', bus: 'A', links: SITE_LINKS },
  { title: 'ACCESS', bus: 'B', links: ACCESS_LINKS },
  { title: 'LEGAL', bus: 'C', links: LEGAL_LINKS },
];
const pads = [
  ...SITE_LINKS.map((l, i) => ({ ...l, x: 98, y: LEFT[i].y, code: 'A' + (i + 1) })),
  ...ACCESS_LINKS.map((l, i) => ({ ...l, x: 992, y: RIGHT[i].y, code: 'B' + (i + 1) })),
  ...LEGAL_LINKS.map((l, i) => ({ ...l, x: 992, y: RIGHT[i + 4].y, code: 'C' + (i + 1) })),
];
const vias = [...LEFT.map((t) => [300, t.y]), ...RIGHT.map((t) => [980, t.y])];

const tag = 'font-mono text-[10px] tracking-[0.35em] text-dim';

/** Footer look 3: a circuit board. RADAR is a windowed EPROM; signal runs along the traces to every link. */
export function CircuitLook() {
  return (
    <div className="ft-dots relative text-ink">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_45%_60%_at_50%_47%,rgb(var(--glow)/0.09),transparent_70%)]"
      />
      <div className="relative mx-auto max-w-[1280px] px-4 pt-10 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-md">
            <p className="font-mono text-[10px] tracking-[0.35em] text-phosphor/75">
              RADAR_ <span className="text-dim">· JOB INTELLIGENCE ENGINE</span>
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-dim">
              Watches the careers pages you care about, reads every opening, and drops the ones that fit you into your
              Vault.
            </p>
          </div>
          <p className="flex items-center gap-2.5 font-mono text-[11px] font-bold tracking-[0.3em] text-phosphor">
            <span className="ft-blink size-2 rounded-full bg-phosphor shadow-[0_0_10px_var(--color-phosphor)]" />
            ALL SYSTEMS NOMINAL
          </p>
        </div>

        <svg viewBox="0 0 1280 480" className="mt-2 hidden h-auto w-full lg:block">
          {[...LEFT, ...RIGHT].map((t) => (
            <path key={t.d} className="ft-trace" d={t.d} />
          ))}
          {STUBS.map((d) => (
            <path key={d} className="ft-trace opacity-50" d={d} />
          ))}
          {[...LEFT, ...RIGHT].map((t, i) => (
            <path
              key={'f' + t.d}
              className="ft-flow"
              pathLength={100}
              d={t.d}
              style={{ animationDelay: FLOW_DELAYS[i] }}
            />
          ))}
          <path className="ft-flow opacity-50" pathLength={100} d="M640 90 V0" style={{ animationDelay: '-0.9s' }} />
          <path className="ft-flow opacity-50" pathLength={100} d="M640 357 V480" style={{ animationDelay: '-1.4s' }} />
          {vias.map(([x, y]) => (
            <g key={x + '-' + y}>
              <circle cx={x} cy={y} r="6" fill="#010402" stroke="var(--color-phosphor)" strokeWidth="2" />
              <circle cx={x} cy={y} r="2" fill="#c8ffd4" />
            </g>
          ))}

          <g
            style={{ fontFamily: 'var(--font-jetbrains), monospace' }}
            fontSize="10"
            letterSpacing="3.5"
            fill="#7b9481"
          >
            <text x="98" y="62">
              {'// SITEMAP · BUS A'}
            </text>
            <text x="992" y="42">
              {'// ACCESS · BUS B'}
            </text>
            <text x="992" y="304">
              {'// LEGAL · BUS C'}
            </text>
            <text x="470" y="84" letterSpacing="2" fill="rgba(220,255,227,0.45)">
              U1
            </text>
            <text x="98" y="440" letterSpacing="2" fill="rgba(220,255,227,0.42)">
              RADAR-01 · JOB INTELLIGENCE ENGINE
            </text>
            <text x="98" y="456" letterSpacing="2" fill="rgba(220,255,227,0.28)">
              MADE TO FIND YOU WORK
            </text>
          </g>

          {pads.map((pad) => (
            <Link key={pad.href} href={pad.href} className="ft-pad" aria-label={pad.label}>
              <rect x={pad.x} y={pad.y - 17} width="190" height="34" />
              <text x={pad.x + 12} y={pad.y + 4.5}>
                {pad.label}
              </text>
              <text className="ft-hx" x={pad.x + 178} y={pad.y + 4} textAnchor="end">
                {'0x' + pad.code}
              </text>
            </Link>
          ))}

          <FooterChip p="cd" className="ft-chip" x={480} y={63.33} width={320} height={320} />
        </svg>

        <div className="py-8 lg:hidden">
          <FooterChip p="cm" className="ft-chip mx-auto block h-auto w-64 max-w-full" />
          <div className="mt-10 grid gap-8 sm:grid-cols-3">
            {GROUPS.map((g) => (
              <nav key={g.title} aria-label={g.title}>
                <p className={tag + ' mb-3'}>{`// ${g.title} · BUS ${g.bus}`}</p>
                <ul className="space-y-2">
                  {g.links.map((l, i) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="group flex h-[34px] items-center justify-between border border-phosphor/35 bg-[rgb(0_10_4/0.85)] px-3 font-mono text-xs font-bold tracking-[0.2em] text-phosphor transition-colors hover:bg-phosphor hover:text-black"
                      >
                        {l.label}
                        <span className="text-[9px] font-normal tracking-[0.1em] text-dim group-hover:text-black">
                          {'0x' + g.bus + (i + 1)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
      </div>

      <div className="relative border-t border-phosphor/15 bg-black/85">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-2 px-4 py-4 font-mono text-[10px] tracking-[0.2em] text-dim sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>
            © {new Date().getFullYear()} RADAR <span className="text-phosphor/60">::</span> AI JOB INTELLIGENCE ENGINE
          </span>
          <span>
            SIGNAL <span className="text-phosphor">FLOWING</span> · YOU PRESS SUBMIT
          </span>
          <span>
            BUILT ON <span className="text-phosphor/70">NEXT.JS · SUPABASE · CLERK</span>
          </span>
        </div>
      </div>
    </div>
  );
}
