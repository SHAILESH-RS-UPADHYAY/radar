import Link from 'next/link';
import { ACCESS_LINKS, LEGAL_LINKS, SITE_LINKS } from '../links';
import { FooterChip } from './FooterChip';

// The board, on a 1280×460 grid that scales with the page from 1024px up. The chip sits at (520, 105), so its
// lead rows land on y = 140 + 15k: the left traces leave from 170..290 and the right ones from 155..305.
const LEFT = [
  { d: 'M540 170 H470 L390 90 H300', y: 90 },
  { d: 'M540 200 H470 L430 160 H300', y: 160 },
  { d: 'M540 230 H300', y: 230 },
  { d: 'M540 260 H470 L430 300 H300', y: 300 },
  { d: 'M540 290 H470 L390 370 H300', y: 370 },
];
const RIGHT = [
  { d: 'M740 155 H810 L895 70 H980', y: 70 },
  { d: 'M740 185 H810 L865 130 H980', y: 130 },
  { d: 'M740 215 H810 L835 190 H980', y: 190 },
  { d: 'M740 245 H810 L815 250 H980', y: 250 },
  { d: 'M740 275 H810 L865 330 H980', y: 330 },
  { d: 'M740 305 H810 L895 390 H980', y: 390 },
];
// Off-board traces from the chip's top and bottom leads (decoration only).
const STUBS = [
  'M580 125 V60 L540 20 V0',
  'M620 125 V0',
  'M660 125 V40 L700 0',
  'M700 125 V70 L760 10 H900',
  'M600 325 V380 L560 420 V460',
  'M640 325 V460',
  'M680 325 V380 L720 420 V460',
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

        <svg viewBox="0 0 1280 460" className="mt-2 hidden h-auto w-full lg:block">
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
          <path className="ft-flow opacity-50" pathLength={100} d="M620 125 V0" style={{ animationDelay: '-0.9s' }} />
          <path className="ft-flow opacity-50" pathLength={100} d="M640 325 V460" style={{ animationDelay: '-1.4s' }} />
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
            <text x="500" y="122" letterSpacing="2" fill="rgba(220,255,227,0.45)">
              U1
            </text>
            <text x="712" y="356" letterSpacing="2" fill="rgba(220,255,227,0.42)">
              RADAR · JOB INTELLIGENCE ENGINE
            </text>
            <text x="712" y="372" letterSpacing="2" fill="rgba(220,255,227,0.28)">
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

          <FooterChip p="cd" className="ft-chip" x={520} y={105} width={240} height={240} />
        </svg>

        <div className="py-8 lg:hidden">
          <FooterChip p="cm" className="ft-chip mx-auto block h-auto w-52" />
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
