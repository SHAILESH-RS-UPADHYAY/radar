'use client';

import { useEffect, useRef, useState } from 'react';
import { loadOf, type AutopilotSettings, type Pile } from '@/lib/autopilot/autopilot';
import type { QueueRow } from './useRunner';

const MAX = 50;
/** While ZERO-DAY stays open the look changes this often, never under your pointer or focus. */
const SWAP_MS = 3 * 60_000;
const PILES = ['vault', 'overclock'] as const;
const NAME: Record<Pile, string> = { vault: 'VAULT · GHOST MODE', overclock: 'OVERCLOCK' };
const TONE = {
  vault: {
    text: 'text-phosphor',
    rim: 'border-phosphor/30',
    edge: 'border-phosphor',
    fill: 'bg-phosphor/10',
    bar: 'bg-phosphor shadow-[0_0_10px_var(--color-phosphor)]',
    slot: {
      sent: 'border-phosphor bg-phosphor shadow-[0_0_8px_var(--color-phosphor)]',
      ready: 'border-phosphor bg-phosphor/55',
      tailor: 'border-phosphor bg-phosphor/15',
      empty: 'border-phosphor/45',
      off: 'border-dim/15 bg-dim/10',
    },
  },
  overclock: {
    text: 'text-hud-amber',
    rim: 'border-hud-amber/30',
    edge: 'border-hud-amber',
    fill: 'bg-hud-amber/10',
    bar: 'bg-hud-amber shadow-[0_0_10px_var(--color-hud-amber)]',
    slot: {
      sent: 'border-hud-amber bg-hud-amber shadow-[0_0_8px_var(--color-hud-amber)]',
      ready: 'border-hud-amber bg-hud-amber/55',
      tailor: 'border-hud-amber bg-hud-amber/15',
      empty: 'border-hud-amber/45',
      off: 'border-dim/15 bg-dim/10',
    },
  },
} as const;

const SLOTS = ['sent', 'ready', 'tailor', 'empty'] as const;

type Qty = Pick<AutopilotSettings, Pile>;
type Look = 'magazine' | 'odometer';
interface Props {
  settings: Qty;
  rows: QueueRow[];
  bar: number;
  onChange: (change: Partial<Qty>) => void;
}

function describe(pile: Pile, qty: number, bar: number) {
  if (pile === 'vault')
    return {
      range: `${bar}%+`,
      note: qty ? `Your Vault matches at ${bar}% and up, best first.` : 'Off: ZERO-DAY skips the Vault.',
    };
  if (bar <= 50) return { range: 'NONE', note: 'Your bar is 50% or lower, so every match is in the Vault.' };
  return {
    range: `50-${bar - 1}%`,
    note: qty
      ? `Near misses from 50 to ${bar - 1}%, best first. Each gets a tailored resume just before its form opens.`
      : 'Off: near misses stay in OVERCLOCK.',
  };
}

const Corners = ({ edge }: { edge: string }) => (
  <>
    <span aria-hidden className={`absolute -left-px -top-px size-2.5 border-l-2 border-t-2 ${edge}`} />
    <span aria-hidden className={`absolute -bottom-px -right-px size-2.5 border-b-2 border-r-2 ${edge}`} />
  </>
);

/** The count before the latest change, so a jump fills or drains slot by slot from where it was. */
function useFrom(qty: number) {
  const [seen, setSeen] = useState({ qty, from: qty });
  if (seen.qty !== qty) setSeen({ qty, from: seen.qty });
  return seen.qty === qty ? seen.from : seen.qty;
}

function MagazinePile({ pile, settings, rows, bar, onChange }: Props & { pile: Pile }) {
  const qty = settings[pile];
  const from = useFrom(qty);
  const t = TONE[pile];
  const { range, note } = describe(pile, qty, bar);
  const load = loadOf(rows, bar, pile, qty);
  const id = 'loadout-' + pile;
  // Where each kind of slot ends, in fill order.
  const ends = [load.sent, load.sent + load.ready, load.sent + load.ready + load.tailor, qty];
  const legend = [
    ['SENT', load.sent, t.slot.sent],
    ['READY', load.ready, t.slot.ready],
    ['TO TAILOR', load.tailor, t.slot.tailor],
    ['NO JOB YET', load.empty, t.slot.empty],
  ] as const;
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={`font-mono text-[10px] font-bold tracking-[0.22em] ${t.text}`}>
          {NAME[pile]} <span className="font-normal text-dim">{range}</span>
        </label>
        <span className="shrink-0 whitespace-nowrap font-mono text-lg font-extrabold text-white">
          {qty}
          <span className="text-[10px] font-normal text-dim"> / {MAX}</span>
        </span>
      </div>
      <div className="relative h-[52px]">
        {/* Column by column, so the fill sits under the finger that drags it. */}
        <div
          aria-hidden
          className="absolute inset-0 grid grid-flow-col grid-cols-[repeat(25,minmax(0,1fr))] grid-rows-2 gap-x-[3px] gap-y-1"
        >
          {Array.from({ length: MAX }, (_, i) => {
            const state = SLOTS.find((_, k) => i < ends[k]) ?? 'off';
            const moved = (i >= from && i < qty) || (i >= qty && i < from);
            return (
              <span
                key={i}
                className={`loadout-slot border ${t.slot[state]}`}
                style={{
                  transitionDelay: moved ? `${Math.abs(i - from) * 14}ms` : '0ms',
                  animationDelay: `${i * 8}ms`,
                }}
              />
            );
          })}
        </div>
        <input
          id={id}
          type="range"
          min={0}
          max={MAX}
          value={qty}
          onChange={(e) => onChange({ [pile]: Number(e.target.value) })}
          aria-valuetext={`${qty} a day`}
          className="loadout-range absolute inset-x-0 -top-1 h-[60px] w-full cursor-ew-resize"
        />
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-[10px] tracking-[0.12em] text-dim">
        {legend
          .filter(([, n]) => n > 0)
          .map(([text, n, swatch]) => (
            <span key={text} className="flex items-center gap-1.5">
              <span className={`size-2 border ${swatch}`} />
              {text} {n}
            </span>
          ))}
      </div>
      <p className="text-xs leading-snug text-dim">{note}</p>
    </section>
  );
}

function OdometerPile({ pile, settings, bar, onChange }: Props & { pile: Pile }) {
  const qty = settings[pile];
  const t = TONE[pile];
  const [bump, setBump] = useState(0);
  const { range, note } = describe(pile, qty, bar);
  const step = (by: number) => {
    const next = qty + by;
    // At a limit the number shakes instead of moving.
    if (next < 0 || next > MAX) return setBump((b) => b + 1);
    onChange({ [pile]: next });
  };
  const button = 'size-10 border font-mono font-bold transition-colors';
  return (
    <section className={`relative border ${t.rim} bg-black/65 p-3.5`}>
      <Corners edge={t.edge} />
      <div className="flex items-baseline justify-between font-mono text-[10px] tracking-[0.22em]">
        <span className={`font-bold ${t.text}`}>{NAME[pile]}</span>
        <span className="text-dim">{range}</span>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label={`${NAME[pile]}: 5 fewer`}
            onClick={() => step(-5)}
            className={`${button} ${t.rim} text-[11px] text-dim hover:text-ink`}
          >
            −5
          </button>
          <button
            type="button"
            aria-label={`${NAME[pile]}: 1 fewer`}
            onClick={() => step(-1)}
            className={`${button} ${t.rim} text-xl ${t.text}`}
          >
            −
          </button>
        </div>
        <div
          className={`flex font-mono text-[56px] font-extrabold leading-none text-white ${bump ? (bump % 2 ? 'loadout-shake-a' : 'loadout-shake-b') : ''}`}
        >
          <span className="sr-only" aria-live="polite">
            {qty} a day
          </span>
          {String(qty)
            .padStart(2, '0')
            .split('')
            .map((d, i) => (
              <span
                key={i}
                aria-hidden
                className={`inline-block h-[1em] overflow-hidden ${i === 0 && qty < 10 ? 'text-phosphor-mute' : ''}`}
              >
                <span className="loadout-reel block" style={{ transform: `translateY(-${d}em)` }}>
                  {'0123456789'.split('').map((n) => (
                    <span key={n} className="block h-[1em]">
                      {n}
                    </span>
                  ))}
                </span>
              </span>
            ))}
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label={`${NAME[pile]}: 1 more`}
            onClick={() => step(1)}
            className={`${button} ${t.edge} ${t.fill} text-xl ${t.text}`}
          >
            +
          </button>
          <button
            type="button"
            aria-label={`${NAME[pile]}: 5 more`}
            onClick={() => step(5)}
            className={`${button} ${t.rim} text-[11px] text-dim hover:text-ink`}
          >
            +5
          </button>
        </div>
      </div>
      <div className="mt-3 h-[3px] bg-dim/20">
        <div className={`loadout-bar h-[3px] ${t.bar}`} style={{ width: `${(qty / MAX) * 100}%` }} />
      </div>
      <p className="mt-2.5 text-xs leading-snug text-dim">{note}</p>
    </section>
  );
}

/** Counts each visit since the page loaded: the magazine comes first, then the looks take turns. */
let visits = 0;

/** How many applications a day ZERO-DAY takes from each pile, as a magazine or an odometer that take turns. */
export function Loadout(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState<Look>('magazine');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every other visit opens on the odometer
    if (visits++ % 2) setLook('odometer');
    let timer: ReturnType<typeof setTimeout>;
    // Each swap restarts the clock, so coming back to the tab never swaps twice in a row.
    const swap = (busy: string) => {
      if (document.visibilityState === 'visible' && !box.current?.matches(busy))
        setLook((l) => (l === 'magazine' ? 'odometer' : 'magazine'));
      clearTimeout(timer);
      timer = setTimeout(() => swap(':hover, :focus-within'), SWAP_MS);
    };
    // Coming back from another tab swaps too; the clock waits while your pointer is on it.
    const back = () => document.visibilityState === 'visible' && swap(':focus-within');
    timer = setTimeout(() => swap(':hover, :focus-within'), SWAP_MS);
    document.addEventListener('visibilitychange', back);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);
  const total = props.settings.vault + props.settings.overclock;
  return (
    <div ref={box}>
      <div key={look} className="loadout-in">
        {look === 'magazine' ? (
          <div className="relative space-y-5 border border-phosphor/25 bg-black/65 px-4 pb-3.5 pt-4">
            <Corners edge="border-phosphor" />
            {PILES.map((pile) => (
              <MagazinePile key={pile} pile={pile} {...props} />
            ))}
          </div>
        ) : (
          <div className="space-y-3.5">
            {PILES.map((pile) => (
              <OdometerPile key={pile} pile={pile} {...props} />
            ))}
          </div>
        )}
      </div>
      <div className="mt-3.5 flex items-center justify-between border border-dashed border-phosphor/25 px-3.5 py-2.5 font-mono">
        <span className="text-[10px] tracking-[0.25em] text-dim">PAYLOAD / DAY</span>
        <span className="text-[22px] font-extrabold text-phosphor">{total}</span>
      </div>
      {look === 'magazine' && (
        <p className="mt-2 font-mono text-[10px] tracking-[0.2em] text-dim">DRAG ACROSS A MAGAZINE TO LOAD IT</p>
      )}
    </div>
  );
}
