import type { SVGProps } from 'react';
import { SCAN_HOURS } from '@/lib/site';

// RADAR as a UV-EPROM: a ceramic package with a round quartz window over the die. On the die, the four stages
// (scrape, match, vault, inbox) light in turn around a radar core whose beam turns; bond wires run from the die to
// the package. Drawn on a 240×240 grid; the body is 20..220 and the leads stick out 16px on every side.

const SIDE = Array.from({ length: 12 }, (_, i) => 35 + i * 15); // left/right lead centres (y)
const EDGE = Array.from({ length: 9 }, (_, i) => 40 + i * 20); // top/bottom lead centres (x)
const WIRE = [-36, -24, -12, 0, 12, 24, 36]; // bond wires per side, around the die centre
const TRAIL = [0.7, 0.55, 0.44, 0.35, 0.28, 0.22, 0.17, 0.13, 0.1, 0.07, 0.05, 0.03]; // beam fade, 5° a step

const BODY = 'M30 20 H214 Q220 20 220 26 V214 Q220 220 214 220 H26 Q20 220 20 214 V30 Z';
const BLOCKS = [
  { x: 81, y: 75, fill: 'bus', name: 'SCRAPE', w: 14.5, delay: '0s' },
  { x: 81, y: 131, fill: 'hatch', name: 'MATCH', w: 12.5, delay: '0.9s' },
  { x: 129, y: 75, fill: 'sram', name: 'VAULT', w: 12.5, delay: '1.8s' },
  { x: 129, y: 131, fill: 'dots', name: 'INBOX', w: 12.5, delay: '2.7s' },
];
const LINE = 'rgba(0,255,65,0.4)';
const WIRE_STROKE = 'rgba(215,255,225,0.75)';
const METAL = 'rgba(200,255,215,0.6)';

/** `p` prefixes the ids of its gradients, so two chips on one page (desktop and phone) never share them. */
export function FooterChip({ p, ...svg }: { p: string } & SVGProps<SVGSVGElement>) {
  const id = (n: string) => `${p}-${n}`;
  const url = (n: string) => `url(#${id(n)})`;
  const metal = (dir: 'h' | 'v') => (
    <linearGradient id={id('lead' + dir)} x1="0" y1="0" x2={dir === 'h' ? 0 : 1} y2={dir === 'h' ? 1 : 0}>
      <stop offset="0" stopColor="#e6ffeb" />
      <stop offset="0.5" stopColor="#8fbf9a" />
      <stop offset="1" stopColor="#2a4632" />
    </linearGradient>
  );
  return (
    <svg viewBox="0 0 240 240" overflow="visible" aria-hidden="true" {...svg}>
      <defs>
        <linearGradient id={id('pkg')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b2a20" />
          <stop offset="0.45" stopColor="#0c140f" />
          <stop offset="1" stopColor="#040705" />
        </linearGradient>
        {metal('h')}
        {metal('v')}
        <pattern id={id('speck')} width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1.5" r="0.35" fill="rgba(220,255,227,0.06)" />
          <circle cx="3.6" cy="3.8" r="0.3" fill="rgba(220,255,227,0.05)" />
        </pattern>
        <radialGradient id={id('glass')} cx="120" cy="114" r="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#04190c" />
          <stop offset="1" stopColor="#010402" />
        </radialGradient>
        <linearGradient id={id('die')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0e3a23" />
          <stop offset="0.55" stopColor="#05170d" />
          <stop offset="1" stopColor="#0b2e1d" />
        </linearGradient>
        <pattern id={id('grid')} width="2" height="2" patternUnits="userSpaceOnUse">
          <rect width="2" height="0.25" fill="rgba(0,255,65,0.08)" />
          <rect width="0.25" height="2" fill="rgba(0,255,65,0.08)" />
        </pattern>
        <pattern id={id('sram')} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
          <rect width="1.6" height="1.6" fill="rgba(0,255,65,0.5)" />
        </pattern>
        <pattern id={id('bus')} width="3" height="2" patternUnits="userSpaceOnUse">
          <rect width="3" height="0.7" fill="rgba(0,255,65,0.45)" />
        </pattern>
        <pattern id={id('hatch')} width="2.4" height="2.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="0.7" height="2.4" fill="rgba(0,255,65,0.45)" />
        </pattern>
        <pattern id={id('dots')} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
          <circle cx="1.2" cy="1.2" r="0.5" fill="rgba(0,255,65,0.6)" />
        </pattern>
        <pattern id={id('route')} width="1.8" height="4" patternUnits="userSpaceOnUse">
          <rect width="0.5" height="4" fill="rgba(0,255,65,0.3)" />
        </pattern>
        <radialGradient id={id('core')} cx="120" cy="114" r="17" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#16622f" />
          <stop offset="0.75" stopColor="#062810" />
          <stop offset="1" stopColor="#021006" />
        </radialGradient>
        <linearGradient id={id('sheen')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#00ffc8" stopOpacity="0" />
          <stop offset="0.4" stopColor="#00ffc8" stopOpacity="0.24" />
          <stop offset="0.55" stopColor="#9aa8ff" stopOpacity="0.22" />
          <stop offset="0.7" stopColor="#00ff41" stopOpacity="0.24" />
          <stop offset="1" stopColor="#00ff41" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id('glare')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={id('win')}>
          <circle cx="120" cy="114" r="61" />
        </clipPath>
        <clipPath id={id('dieclip')}>
          <rect x="78" y="72" width="84" height="84" />
        </clipPath>
        <path id={id('wedge')} d="M120 114 L120 97 A17 17 0 0 1 121.48 97.06 Z" fill="#00ff41" />
      </defs>

      {/* Gull-wing leads, the outer 3.5px in shadow where they bend down to the board. */}
      {SIDE.map((y) => (
        <g key={'s' + y}>
          <rect x="4" y={y - 2.5} width="16" height="5" rx="0.8" fill={url('leadh')} />
          <rect x="4" y={y - 2.5} width="3.5" height="5" fill="rgba(0,0,0,0.3)" />
          <rect x="220" y={y - 2.5} width="16" height="5" rx="0.8" fill={url('leadh')} />
          <rect x="232.5" y={y - 2.5} width="3.5" height="5" fill="rgba(0,0,0,0.3)" />
        </g>
      ))}
      {EDGE.map((x) => (
        <g key={'e' + x}>
          <rect x={x - 2.5} y="4" width="5" height="16" rx="0.8" fill={url('leadv')} />
          <rect x={x - 2.5} y="4" width="5" height="3.5" fill="rgba(0,0,0,0.3)" />
          <rect x={x - 2.5} y="220" width="5" height="16" rx="0.8" fill={url('leadv')} />
          <rect x={x - 2.5} y="232.5" width="5" height="3.5" fill="rgba(0,0,0,0.3)" />
        </g>
      ))}

      {/* Ceramic body: pin-1 corner chamfered, lit from the top left. */}
      <path d={BODY} fill={url('pkg')} stroke="rgba(0,255,65,0.45)" />
      <path d={BODY} fill={url('speck')} />
      <path d="M30.5 21.5 H213.5 M21 30 L30 21" fill="none" stroke="rgba(225,255,232,0.24)" strokeWidth="0.8" />
      <path d="M21.5 30.5 V213.5" fill="none" stroke="rgba(225,255,232,0.12)" strokeWidth="0.8" />
      <path d="M25 218.5 H214 M218.5 26 V214" fill="none" stroke="rgba(0,0,0,0.7)" />
      <circle cx="34" cy="33" r="3.4" fill="#030604" stroke="rgba(0,255,65,0.3)" strokeWidth="0.6" />
      <path d="M31.4 31.4 A3.4 3.4 0 0 1 36.6 31.4" fill="none" stroke="rgba(0,0,0,0.85)" strokeWidth="0.8" />

      {/* The quartz window: recess, bevel and seal ring, then everything seen through the glass. */}
      <circle cx="120" cy="114" r="68" fill="#040805" stroke="rgba(0,0,0,0.85)" strokeWidth="2" />
      <circle cx="120" cy="114" r="66.4" fill="none" stroke="rgba(225,255,232,0.1)" strokeWidth="0.8" />
      <circle cx="120" cy="114" r="63.4" fill="none" stroke="rgba(190,255,205,0.5)" strokeWidth="1.4" />
      <g clipPath={url('win')}>
        <circle cx="120" cy="114" r="62" fill={url('glass')} />
        {WIRE.map((o) => {
          const c = 114 + o; // y on the left/right sides
          const m = 120 + o; // x on the top/bottom sides
          return (
            <g key={'w' + o}>
              <rect x="63" y={c - 1.2} width="5" height="2.4" fill={METAL} />
              <path d={`M68 ${c} Q74 ${c - 4} 79.6 ${c}`} fill="none" stroke={WIRE_STROKE} strokeWidth="0.5" />
              <rect x="79.4" y={c - 1.2} width="2.4" height="2.4" fill={METAL} />
              <rect x="172" y={c - 1.2} width="5" height="2.4" fill={METAL} />
              <path d={`M172 ${c} Q166 ${c - 4} 160.4 ${c}`} fill="none" stroke={WIRE_STROKE} strokeWidth="0.5" />
              <rect x="158.2" y={c - 1.2} width="2.4" height="2.4" fill={METAL} />
              <rect x={m - 1.2} y="57" width="2.4" height="5" fill={METAL} />
              <path d={`M${m} 62 Q${m + 4} 68 ${m} 73.6`} fill="none" stroke={WIRE_STROKE} strokeWidth="0.5" />
              <rect x={m - 1.2} y="73.4" width="2.4" height="2.4" fill={METAL} />
              <rect x={m - 1.2} y="166" width="2.4" height="5" fill={METAL} />
              <path d={`M${m} 166 Q${m + 4} 160 ${m} 154.4`} fill="none" stroke={WIRE_STROKE} strokeWidth="0.5" />
              <rect x={m - 1.2} y="152.2" width="2.4" height="2.4" fill={METAL} />
            </g>
          );
        })}

        <rect x="78" y="72" width="84" height="84" fill={url('die')} stroke="rgba(0,255,65,0.55)" strokeWidth="0.5" />
        <rect x="78" y="72" width="84" height="84" fill={url('grid')} />
        {BLOCKS.map((b) => (
          <rect
            key={b.name}
            x={b.x}
            y={b.y}
            width="30"
            height="22"
            fill={url(b.fill)}
            stroke={LINE}
            strokeWidth="0.4"
          />
        ))}
        <rect x="81" y="100" width="16" height="28" fill={url('route')} />
        <rect x="143" y="100" width="16" height="28" fill={url('route')} />
        <rect x="114" y="75" width="12" height="14" fill="rgba(0,255,65,0.16)" stroke={LINE} strokeWidth="0.4" />
        <rect x="114" y="139" width="12" height="14" fill="rgba(0,255,65,0.16)" stroke={LINE} strokeWidth="0.4" />
        {/* The pipeline runs: each stage flares in turn, one 3.6s beam turn for all four. */}
        {BLOCKS.map((b) => (
          <rect
            key={'a' + b.name}
            className="ft-act"
            x={b.x}
            y={b.y}
            width="30"
            height="22"
            fill="#00ff41"
            style={{ animationDelay: b.delay }}
          />
        ))}
        <g
          style={{ fontFamily: 'var(--font-jetbrains), monospace' }}
          fontSize="3.6"
          fontWeight="700"
          letterSpacing="0.3"
        >
          {BLOCKS.map((b) => (
            <g key={'l' + b.name}>
              <rect x={b.x + 1} y={b.y + 16.6} width={b.w} height="4.6" fill="rgba(1,8,4,0.88)" />
              <text x={b.x + 2} y={b.y + 20.2} fill="rgba(220,255,227,0.85)">
                {b.name}
              </text>
            </g>
          ))}
        </g>

        <circle
          cx="120"
          cy="114"
          r="18.6"
          fill="none"
          stroke="rgba(0,255,65,0.35)"
          strokeWidth="0.6"
          strokeDasharray="0.5 1.45"
        />
        <circle cx="120" cy="114" r="17" fill={url('core')} stroke="rgba(0,255,65,0.75)" strokeWidth="0.6" />
        <circle cx="120" cy="114" r="11.4" fill="none" stroke="rgba(0,255,65,0.25)" strokeWidth="0.4" />
        <circle cx="120" cy="114" r="5.8" fill="none" stroke="rgba(0,255,65,0.25)" strokeWidth="0.4" />
        <path d="M103 114 H137 M120 97 V131" stroke="rgba(0,255,65,0.2)" strokeWidth="0.35" />
        <g className="ft-core">
          {TRAIL.map((o, i) => (
            <use key={i} href={'#' + id('wedge')} transform={`rotate(${-5 * i} 120 114)`} opacity={o} />
          ))}
          <line x1="120" y1="114" x2="121.48" y2="97.06" stroke="#e6ffec" strokeWidth="0.7" />
        </g>
        {/* Blips flash as the beam passes: delay = bearing as a share of the 3.6s turn. */}
        <circle className="ft-cblip" cx="126" cy="104" r="0.9" fill="#e6ffec" style={{ animationDelay: '-3.29s' }} />
        <circle className="ft-cblip" cx="113" cy="121" r="0.9" fill="#e6ffec" style={{ animationDelay: '-1.35s' }} />
        <circle cx="120" cy="114" r="3" fill="rgba(0,255,65,0.35)" />
        <circle cx="120" cy="114" r="1.5" fill="#e6ffec" />

        <g clipPath={url('dieclip')}>
          <rect className="ft-sheen" x="40" y="72" width="40" height="84" fill={url('sheen')} />
        </g>
        <ellipse cx="98" cy="84" rx="38" ry="11" transform="rotate(-38 98 84)" fill={url('glare')} />
        <circle cx="88" cy="76" r="1.6" fill="rgba(255,255,255,0.45)" />
        <circle cx="120" cy="114" r="61.5" fill="none" stroke="rgba(0,0,0,0.75)" strokeWidth="3" />
      </g>

      {/* Laser-etched markings: name, part number and date code (2026, week 49). */}
      <g style={{ fontFamily: 'var(--font-jetbrains), monospace' }}>
        <text x="30.6" y="208.6" fontSize="10" fontWeight="800" letterSpacing="3" fill="rgba(0,0,0,0.75)">
          RADAR
        </text>
        <text x="30" y="208" fontSize="10" fontWeight="800" letterSpacing="3" fill="rgba(220,255,227,0.55)">
          RADAR
        </text>
        <text x="210" y="207.5" fontSize="6" letterSpacing="1" textAnchor="end" fill="rgba(220,255,227,0.34)">
          JIE-01 · 26W49
        </text>
        <text x="210" y="34" fontSize="5.5" letterSpacing="1" textAnchor="end" fill="rgba(220,255,227,0.26)">
          SCAN · {SCAN_HOURS}H
        </text>
      </g>
    </svg>
  );
}
