'use client';

// The dashboard's navigation. A laptop or a tablet gets the deck: every section and page as one object, in five looks
// that take turns (a patch bay, a honeycomb, a row of counters, hanging signs, a rail of scopes). A phone gets five
// sections at the bottom, under the thumb, in four looks, and the More sheet holds what that bar has no room for. A
// look changes when a section is opened, and by itself once the page has been left alone for a few minutes.
// The looks are drawn in section-nav.css from two attributes on the page's root (data-deck, data-bar). Every part of
// every look is in the page all the time, so a change of look makes and drops no element: the section that was opened
// keeps the focus, and nothing is fetched or laid out twice.

import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/hud/Modal';
import { NavIcon, type NavIconName } from '@/components/hud/NavIcon';
import './section-nav.css';

export type NavItem = {
  key: string;
  /** The full name: the deck on wide screens and the More sheet. */
  label: string;
  /** The name that fits a slot of the phone's bar, a narrow deck and the rail. */
  short: string;
  icon: NavIconName;
  /** null draws no count. */
  count: number | null;
  /** The count is of jobs waiting for an answer, so the More sheet fills its chip. A list's size gets the outline. */
  waiting?: boolean;
  /** What a counter's wheels read when there is no count. */
  word?: string;
  /** A page of its own. Without it the item is a section of the dashboard. */
  href?: string;
  /** One line on what is inside: the More sheet and the rail print it, a link shows it on hover. */
  hint: string;
  /** The tour stop that points at this item. */
  tour?: string;
};

/** A laptop's looks, in the order they take turns. */
const DECKS = ['patch', 'hive', 'odo', 'tags', 'rail'] as const;
type Deck = (typeof DECKS)[number];
/** A phone's looks over twelve turns: the horizon every other time, the signs four times, the scopes and the file
 *  tabs once each. No look follows itself, round the end of the list too. */
const BARS = [
  'horizon',
  'tags',
  'horizon',
  'tags',
  'horizon',
  'scope',
  'horizon',
  'tags',
  'horizon',
  'tags',
  'horizon',
  'dossier',
] as const;

/** A look that nobody changed stays this long before it changes by itself. */
const REST_MS = 4 * 60_000;
// Whose turn it is, and when the last one was taken. Both outlive the page, so the turns go on when the dashboard is
// left for a page of its own and opened again.
let turns = 0;
let turnedAt = 0;

/** A page of its own is being opened: the dashboard comes back in the next looks. Nothing is drawn again for it. */
export function passTurn() {
  turns += 1;
  turnedAt = performance.now();
}

/** The looks the navigation wears now, and `turn` to hand it to the next ones. */
export function useNavLooks() {
  const [n, setN] = useState(turns);
  // The looks a page arrives with are simply there. Only a later one opens.
  const [born] = useState(n);
  const turn = useCallback(() => {
    passTurn();
    setN(turns);
  }, []);

  useEffect(() => {
    // A page that changes by itself is motion nobody asked for.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    turnedAt ||= performance.now();
    let input = performance.now();
    // All a movement of the hand costs: one number is written.
    const touched = () => {
      input = performance.now();
    };
    // Nothing moves under a hand. `away`: the tab was out of sight, so nobody was reading it.
    const rest = (away: boolean) => {
      const now = performance.now();
      if (document.hidden || now - turnedAt < REST_MS || (!away && now - input < REST_MS)) return;
      if (document.querySelector('[role="dialog"]') || document.activeElement?.matches('input, textarea, select'))
        return;
      turn();
    };
    const back = () => rest(true);
    const quiet = { passive: true, capture: true } as const;
    const hands = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll'] as const;
    for (const event of hands) window.addEventListener(event, touched, quiet);
    document.addEventListener('visibilitychange', back);
    const timer = setInterval(rest, 30_000, false);
    return () => {
      for (const event of hands) window.removeEventListener(event, touched, quiet);
      document.removeEventListener('visibilitychange', back);
      clearInterval(timer);
    };
  }, [turn]);

  return {
    deck: DECKS[n % DECKS.length],
    bar: BARS[n % BARS.length],
    turns: n,
    turned: n !== born,
    turn,
  };
}

/** A count as a round chip, in the More sheet. */
function Chip({ item }: { item: NavItem }) {
  if (item.count === null) return null;
  return (
    <span
      className={
        'min-w-4 rounded-full text-center font-mono text-label font-bold tracking-normal ' +
        (item.waiting && item.count > 0
          ? 'bg-phosphor px-1 leading-4 text-black'
          : 'border border-phosphor/40 bg-black px-[3px] leading-[14px] text-phosphor-low')
      }
    >
      {item.count}
    </span>
  );
}

/** A counter's wheels. Each one carries its character three times with another between, so it can roll two places
 *  and land where it began. */
function Reel({ item }: { item: NavItem }) {
  const text = item.count === null ? (item.word ?? '') : String(item.count).padStart(3, '0');
  const zeros = item.count === null ? 0 : text.length - String(item.count).length;
  return (
    <span className="dk-reel" aria-hidden="true">
      {[...text].map((ch, i) => (
        <span key={i} className={i < zeros ? 'dk-cell dk-zero' : 'dk-cell'}>
          <i className="dk-roll" style={{ '--i': i } as CSSProperties}>
            <b>{ch}</b>
            <b>{/\d/.test(ch) ? (+ch + 5) % 10 : '-'}</b>
            <b>{ch}</b>
          </i>
        </span>
      ))}
    </span>
  );
}

// A sign that is touched swings and comes to rest by itself, as a hanging thing does: the swing is not cut short when
// the pointer leaves. Only the signs swing, so the class is left alone in the other looks.
const swing = {
  onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.closest('[data-deck="tags"]')) e.currentTarget.classList.add('dk-swing');
  },
  onAnimationEnd: (e: React.AnimationEvent<HTMLElement>) => {
    if (e.animationName === 'dk-swing') e.currentTarget.classList.remove('dk-swing');
  },
};

/** One section in the deck. The item is a plain box that a thumb or a pointer has all of. The body inside it carries
 *  the look, with the parts of all five looks in it: a look shows its own. */
function DeckItem({
  item,
  index,
  on,
  look,
  onOpen,
}: {
  item: NavItem;
  index: number;
  on: boolean;
  look: Deck;
  onOpen: (key: string) => void;
}) {
  // Read out as the name and then the number. A look may print the short name, so the spoken name has that in it too.
  const name = item.label.includes(item.short) ? item.label : item.label + ' (' + item.short + ')';
  const inside = (
    <span className="dk-body">
      <i className="dk-pin" />
      <span className="dk-face">
        <span className="dk-win">
          <span className="dk-lamp">
            <NavIcon name={item.icon} className="" />
          </span>
          <Reel item={item} />
        </span>
        <b className="dk-name">{item.label}</b>
        <b className="dk-short">{item.short}</b>
        {item.count !== null && <span className="dk-ct">{item.count}</span>}
      </span>
      <i className="dk-sock" />
      <span className="dk-fly">
        <b>{item.label}</b>
        <small>{item.hint}</small>
      </span>
    </span>
  );
  const shared = {
    'aria-label': item.count === null ? name : name + ', ' + item.count,
    'data-tour': item.tour,
    'data-i': index,
    'data-k': item.key,
    className: 'dk-it',
    ...swing,
  };
  return item.href ? (
    // The rail prints the hint beside the scope, so there it is no tooltip as well.
    <Link href={item.href} title={look === 'rail' ? undefined : item.hint} onClick={passTurn} {...shared}>
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={() => onOpen(item.key)} aria-current={on ? 'page' : undefined} {...shared}>
      {inside}
    </button>
  );
}

/** Tablets and laptops: every section and page, in the look whose turn it is. A thin rule parts the sections from
 *  the pages. */
export function SectionDeck({
  items,
  active,
  onOpen,
  look,
}: {
  items: NavItem[];
  active: string;
  onOpen: (key: string) => void;
  look: Deck;
}) {
  // The honeycomb stands at the top of the page. Once it has gone under the top bar, the sections are a row under
  // that bar. The mark keeps the honeycomb's place in every look, while the sections themselves move.
  const mark = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    // 57 px: the top bar and its line (--nav-head).
    const seen = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), {
      rootMargin: '-57px 0px 0px 0px',
    });
    seen.observe(mark.current!);
    return () => seen.disconnect();
  }, []);
  const vars = {
    '--n': items.length,
    '--a': items.findIndex((item) => item.key === active),
    // The grid line the patch bay's rule stands on: after SIGNAL's column and the sections'.
    '--sep': items.filter((item) => !item.href).length + 2,
  } as CSSProperties;
  return (
    <>
      <div ref={mark} aria-hidden="true" className="dk-mark on-deck" />
      <nav
        data-tour="tabs"
        aria-label="Dashboard sections"
        data-stuck={stuck || undefined}
        className="deck on-deck"
        style={vars}
      >
        <div className="dk-in">
          {/* The patch bay: where the cable starts, and the cable. The solid one runs into the open section's socket,
              the dashed one to the socket under the pointer. */}
          <span className="dk-src" aria-hidden="true">
            <b>SIGNAL</b>
            <i className="dk-sock" />
          </span>
          <span className="dk-wire" aria-hidden="true">
            <svg viewBox="0 0 100 30" preserveAspectRatio="none">
              <path className="dk-ghost" d="M0 0C0 30 100 30 100 0" />
              <path className="dk-shade" d="M0 0C0 30 100 30 100 0" />
              <path className="dk-cable" d="M0 0C0 30 100 30 100 0" />
            </svg>
            <i className="dk-plug" />
          </span>
          {items.map((item, i) => (
            <Fragment key={item.key}>
              {item.href && i > 0 && !items[i - 1].href && <i aria-hidden="true" className="dk-sep" />}
              <DeckItem item={item} index={i} on={item.key === active} look={look} onOpen={onOpen} />
            </Fragment>
          ))}
        </div>
      </nav>
    </>
  );
}

/** One section in the phone's bar: its icon with the count beside it, and its name underneath. */
function BarItem({
  item,
  place,
  on,
  onOpen,
}: {
  item: NavItem;
  /** Steps to the left or right of the bar's middle. */
  place: number;
  on: boolean;
  onOpen: (key: string) => void;
}) {
  // The face carries the look's shape. The item around it stays a plain box, so its focus ring is never cut.
  const inside = (
    <>
      <i className="sec-pin" />
      <span className="sec-face">
        <span className="sec-top">
          <span className="sec-lamp">
            <NavIcon name={item.icon} className="h-4 w-4" />
          </span>
          {item.count !== null && <span className="sec-ct">{item.count}</span>}
        </span>
        <span className="sec-name">{item.short}</span>
      </span>
    </>
  );
  const shared = {
    // Read out as the name and then the number. Left to its text, an item would say the number first.
    'aria-label': item.count === null ? undefined : item.short + ', ' + item.count,
    'data-tour': item.tour,
    'data-k': item.key,
    className: 'sec-item',
    style: { '--k': place } as CSSProperties,
  };
  return item.href ? (
    <Link href={item.href} title={item.hint} onClick={passTurn} {...shared}>
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={() => onOpen(item.key)} aria-current={on ? 'page' : undefined} {...shared}>
      {inside}
    </button>
  );
}

/** Phones: five sections at the bottom of the screen, clear of the system's own bar. */
export function SectionBar({
  items,
  active,
  onOpen,
}: {
  items: NavItem[];
  active: string;
  onOpen: (key: string) => void;
}) {
  const mid = (items.length - 1) / 2;
  // The horizon's beam points at the section in view. A section that sits behind MORE has no lamp to point at.
  const at = items.findIndex((item) => item.key === active);
  return (
    <nav
      data-tour="tabs"
      aria-label="Dashboard sections"
      data-none={at < 0 || undefined}
      className="sec-nav on-bar"
      style={{ '--a': at - mid } as CSSProperties}
    >
      <span className="sec-dome" aria-hidden="true">
        <i className="sec-disc">
          <i className="sec-beam" />
        </i>
      </span>
      <div className="sec-bar">
        <div className="sec-row">
          {items.map((item, i) => (
            <BarItem key={item.key} item={item} place={i - mid} on={item.key === active} onOpen={onOpen} />
          ))}
        </div>
      </div>
    </nav>
  );
}

/** What the phone's bar has no room for, one large row each. */
export function MoreSheet({
  open,
  onClose,
  items,
  active,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  items: NavItem[];
  active: string;
  onOpen: (key: string) => void;
}) {
  const row =
    'nv-host flex min-h-14 w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-phosphor/[0.06]';
  return (
    <Modal open={open} onClose={onClose} label="NAV://MORE">
      <ul className="-m-5 divide-y divide-phosphor/10 sm:-m-6">
        {items.map((item) => {
          const on = item.key === active;
          const inside = (
            <>
              <NavIcon
                name={item.icon}
                className={'h-[22px] w-[22px] ' + (on ? 'text-phosphor' : 'text-phosphor-low')}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-sm font-bold tracking-label text-ink">{item.label}</span>
                <span className="mt-0.5 block text-xs text-dim">{item.hint}</span>
              </span>
              <Chip item={item} />
              <NavIcon name="chevron" className="h-4 w-4 text-dim" />
            </>
          );
          return (
            <li key={item.key}>
              {item.href ? (
                <Link href={item.href} onClick={passTurn} className={row}>
                  {inside}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => (onClose(), onOpen(item.key))}
                  aria-current={on ? 'page' : undefined}
                  className={row}
                >
                  {inside}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
