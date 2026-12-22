// RADAR's logo: the dial from my portfolio, a steel bezel around a phosphor face with a gold hub. The beam turns once in
// 3.2 s, and the gold job lights up and pings as the beam crosses it. The motion is in globals.css. Under
// prefers-reduced-motion it stands still with the beam on the job, like public/brand/radar-dial.svg.
import { useId } from 'react';

const GREEN = '#00FF41';
const MINT = '#B6FFC6';
const GOLD = '#FACC15';

export function RadarDial({ className = '' }: { className?: string }) {
  // Two dials on a page must not share ids, and useId has characters that url(#id) cannot hold.
  const id = 'dial' + useId().replace(/\W/g, '');
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      className={'shrink-0 rounded-full ' + className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id + 's'} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b211e" />
          <stop offset="0.16" stopColor="#7c8883" />
          <stop offset="0.34" stopColor="#161b19" />
          <stop offset="0.52" stopColor="#3b4541" />
          <stop offset="0.7" stopColor="#c4ccc8" />
          <stop offset="0.84" stopColor="#1c2320" />
          <stop offset="1" stopColor="#4d5853" />
        </linearGradient>
        <radialGradient id={id + 'f'} cx="0.45" cy="0.4">
          <stop offset="0" stopColor="#07301a" />
          <stop offset="0.65" stopColor="#03160b" />
          <stop offset="1" stopColor="#010703" />
        </radialGradient>
        <radialGradient id={id + 'g'} cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff8d6" />
          <stop offset="0.4" stopColor="#f5c542" />
          <stop offset="1" stopColor="#7a5300" />
        </radialGradient>
        <linearGradient id={id + 'b'} x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor={GREEN} stopOpacity="0.8" />
          <stop offset="1" stopColor={GREEN} stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="9.5" fill={`url(#${id}f)`} />
      <circle cx="12" cy="12" r="10.7" stroke={`url(#${id}s)`} strokeWidth="2.4" />
      <circle cx="12" cy="12" r="11.85" stroke="#fff" strokeOpacity="0.28" strokeWidth="0.15" />
      <circle cx="12" cy="12" r="9.5" stroke="#000" strokeOpacity="0.8" strokeWidth="0.2" />
      <path d="M12 0.6V2.2" stroke={GOLD} strokeWidth="0.55" transform="rotate(22.5 12 12)" />
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          d="M12 3.2V4.6"
          stroke={MINT}
          strokeOpacity={i % 3 ? 0.55 : 1}
          strokeWidth={i % 3 ? 0.35 : 0.6}
          strokeLinecap="butt"
          transform={`rotate(${i * 30} 12 12)`}
        />
      ))}
      <circle cx="12" cy="12" r="5.2" stroke={GREEN} strokeOpacity="0.6" strokeWidth="0.35" />
      <g className="gl-sweep">
        <path d="M12 12L12 2.5A9.5 9.5 0 0 0 4.22 6.55Q7.6 9.6 12 12Z" fill={`url(#${id}b)`} />
        <path d="M12 12V2.7" stroke={MINT} strokeWidth="0.7" />
      </g>
      <circle className="gl-ping" cx="15.8" cy="7.2" r="1.1" stroke={GOLD} strokeWidth="0.5" />
      <circle className="gl-blip" cx="15.8" cy="7.2" r="1.1" fill={GOLD} />
      <circle cx="12" cy="12" r="1.5" fill={`url(#${id}g)`} stroke="#000" strokeOpacity="0.7" strokeWidth="0.2" />
    </svg>
  );
}

/** The dial while a page loads. It fades in after a moment, so a page that opens at once never flashes it. */
export function DialLoader({ label = 'LOADING' }: { label?: string }) {
  return (
    <div role="status" className="dial-loader flex flex-col items-center gap-6">
      <RadarDial className="size-28 shadow-[0_0_70px_rgb(var(--glow)/0.35)]" />
      {/* The left padding evens out the space after the last letter. */}
      <p className="pl-[0.4em] font-mono text-[11px] tracking-[0.4em] text-phosphor/80">{label}</p>
    </div>
  );
}
