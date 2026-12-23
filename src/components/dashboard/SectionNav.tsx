'use client';

// The dashboard's navigation, as pills: every section is a rounded key of its own with its icon, its count and its
// name, and the one in view is filled. Tablets and laptops get one row of them; a phone gets five at the bottom, under
// the thumb, and the More sheet holds what that bar has no room for.

import { Fragment } from 'react';
import Link from 'next/link';
import { MotionConfig, motion } from 'framer-motion';
import { Modal } from '@/components/hud/Modal';
import { NavIcon, type NavIconName } from '@/components/hud/NavIcon';

export type NavItem = {
  key: string;
  /** The full name: the row on wide screens and the More sheet. */
  label: string;
  /** The name that fits a pill of the phone's bar. */
  short: string;
  icon: NavIconName;
  /** null draws no count. */
  count: number | null;
  /** The count is of jobs waiting for an answer, so its chip is filled. A list's size gets the outlined one. */
  waiting?: boolean;
  /** A page of its own. Without it the item is a section of the dashboard. */
  href?: string;
  /** One line on what is inside: the More sheet prints it, a link in the row shows it on hover. */
  hint: string;
  /** The tour stop that points at this item. */
  tour?: string;
};

/** A count as a round chip. `on`: it sits on a filled pill, so it is drawn the other way round. */
function Chip({ item, on = false, className = '' }: { item: NavItem; on?: boolean; className?: string }) {
  if (item.count === null) return null;
  return (
    <span
      className={
        'min-w-4 rounded-full text-center font-mono text-label font-bold tracking-normal ' +
        (on
          ? 'bg-black px-1 leading-4 text-phosphor '
          : item.waiting && item.count > 0
            ? 'bg-phosphor px-1 leading-4 text-black '
            : 'border border-phosphor/40 bg-black px-[3px] leading-[14px] text-phosphor-low ') +
        className
      }
    >
      {item.count}
    </span>
  );
}

/** One destination as a pill: its icon with the count at its shoulder, and its name underneath. */
function Pill({
  item,
  name,
  on,
  onOpen,
  fill,
  size,
}: {
  item: NavItem;
  name: string;
  on: boolean;
  onOpen: (key: string) => void;
  /** The layout id of the fill: one per row of pills, so each row slides its own. */
  fill: string;
  /** Height, and how the pill shares its row. */
  size: string;
}) {
  const className =
    'nav-pill relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border px-2 font-mono text-xs font-bold tracking-label whitespace-nowrap transition-colors duration-200 ' +
    size +
    (on
      ? ' border-phosphor text-black'
      : ' border-phosphor/25 bg-phosphor/[0.05] text-ink-soft hover:border-phosphor/60 hover:bg-phosphor/[0.1] hover:text-phosphor active:border-phosphor/60 active:text-phosphor');
  // Read out as the name and then the number. Left to its text, a pill would say the number first, run into the name.
  const spoken = item.count === null ? undefined : name + ', ' + item.count;
  const inside = (
    <>
      {on && (
        // The fill of the section in view. It slides to the next pill and takes its width on the way.
        <motion.span
          layoutId={fill}
          transition={{ type: 'spring', stiffness: 520, damping: 44 }}
          className="nav-fill pointer-events-none absolute -inset-px rounded-2xl bg-phosphor shadow-[0_0_18px_rgb(var(--glow)/0.35)]"
        />
      )}
      {/* The count stands beside the icon and not on top of it, so a pill is always as wide as its count needs. */}
      <span className="relative flex items-start justify-center">
        <NavIcon name={item.icon} className="h-5 w-5" />
        <Chip item={item} on={on} className="-mt-[3px] -ml-[3px]" />
      </span>
      <span className="relative leading-none">{name}</span>
    </>
  );
  return item.href ? (
    <Link href={item.href} title={item.hint} aria-label={spoken} data-tour={item.tour} className={className}>
      {inside}
    </Link>
  ) : (
    <button
      type="button"
      onClick={() => onOpen(item.key)}
      aria-current={on ? 'page' : undefined}
      aria-label={spoken}
      data-tour={item.tour}
      className={className}
    >
      {inside}
    </button>
  );
}

/** Tablets and laptops: every section and page in one row of pills. A thin rule parts the sections from the pages. */
export function SectionRow({
  items,
  active,
  onOpen,
  fill,
  className = '',
}: {
  items: NavItem[];
  active: string;
  onOpen: (key: string) => void;
  fill: string;
  className?: string;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <nav data-tour="tabs" aria-label="Dashboard sections" className={'items-center gap-1.5 ' + className}>
        {items.map((item, i) => (
          <Fragment key={item.key}>
            {item.href && i > 0 && !items[i - 1].href && (
              <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-phosphor/25" />
            )}
            <Pill
              item={item}
              name={item.label}
              on={item.key === active}
              onOpen={onOpen}
              fill={fill}
              size="h-[46px] flex-1"
            />
          </Fragment>
        ))}
      </nav>
    </MotionConfig>
  );
}

/** Phones: five pills at the bottom of the screen, clear of the system's own bar. */
export function SectionBar({
  items,
  active,
  onOpen,
}: {
  items: NavItem[];
  active: string;
  onOpen: (key: string) => void;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <nav
        data-tour="tabs"
        aria-label="Dashboard sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-phosphor/20 bg-black/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto flex h-[60px] max-w-xl items-center gap-1 px-1 max-[339px]:gap-0.5">
          {items.map((item) => (
            <Pill
              key={item.key}
              item={item}
              name={item.short}
              on={item.key === active}
              onOpen={onOpen}
              fill="nav-fill-bar"
              // A pill is as wide as its name or its count needs, plus an equal share of what the row has left. On a
              // screen too narrow for that, each gives up a little of its side room, down to a floor a thumb can hit.
              size="h-12 min-w-11 flex-auto max-[339px]:px-1 max-[339px]:tracking-normal"
            />
          ))}
        </div>
      </nav>
    </MotionConfig>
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
  const row = 'flex min-h-14 w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-phosphor/[0.06]';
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
                <Link href={item.href} className={row}>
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
