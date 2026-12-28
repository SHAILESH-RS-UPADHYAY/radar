'use client';

// UPLINK's place on the dashboard: the right edge of the screen, from 768 px up (a phone has it behind MORE). Three
// looks take turns: a wheel of the people you wrote to, a letter slot, and a tape of the numbers. Each visit starts with
// the next one, and it changes with the bar's own looks. At rest it stays in the page's margin, clear of the cards; a
// pointer or the keyboard opens it. What blinks is a follow-up that is due.
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import Link from 'next/link';
import { useApi } from '@/lib/hooks/use-api';
import type { Entry } from '@/lib/outreach/entry';
import { aboutOf, dayOf, whoOf, type Page } from './shared';
import './uplink.css';

const LOOKS = ['wheel', 'slot', 'tape'] as const;
/** The look this visit starts with: the one after the last visit's. Read once for each time RADAR is opened. */
let first: number | undefined;
function firstLook() {
  if (first === undefined) {
    first = 0;
    try {
      first = (Number(localStorage.getItem('radar:uplink-look')) || 0) % LOOKS.length;
      localStorage.setItem('radar:uplink-look', String(first + 1));
    } catch {
      // no storage: every visit starts with the wheel
    }
  }
  return first;
}
const never = () => () => {};
/** Cards round the wheel, 45 degrees apart. */
const FACES = 8;
const STEP_MS = 2600;

interface Card {
  mark: string;
  name: string;
  about: string;
  due: boolean;
}
const initials = (name: string) => {
  const [a = '', b = ''] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ((b ? a[0] + b[0] : a.slice(0, 2)) || '?').toUpperCase();
};
const cardOf = (e: Entry): Card => ({
  mark: initials(whoOf(e)),
  name: whoOf(e),
  about: aboutOf(e),
  due: !!e.followup_due && e.followup_due <= dayOf(),
});
/** Nothing logged yet: the wheel spells its own name. */
const BLANK: Card[] = [...'UPLINK'].map((mark) => ({
  mark,
  name: 'UPLINK',
  about: 'Nothing is logged yet',
  due: false,
}));

export function UplinkEdge({ turns, onLeave }: { turns: number; onLeave: () => void }) {
  const api = useApi();
  const [top, setTop] = useState<Page | null>(null);
  const [cards, setCards] = useState(BLANK);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const start = useSyncExternalStore(never, firstLook, () => null); // known in the browser only
  const look = start === null ? null : LOOKS[(start + turns) % LOOKS.length];

  useEffect(() => {
    let gone = false;
    const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const ask = async (query: string): Promise<Page | null> => {
      const res = await api('/api/outreach?limit=8&tz=' + tz + query);
      return res.ok ? res.json() : null;
    };
    // It is a way to the page first: without numbers it still leads there.
    void Promise.all([ask('&stats=1&due=1&sort=followup'), ask('&sort=newest')]).then(
      ([due, newest]) => {
        if (gone || !due?.ready) return;
        setTop(due);
        const people = new Map([...due.entries.slice(0, 4), ...(newest?.entries ?? [])].map((e) => [e.id, e]));
        if (people.size) setCards([...people.values()].map(cardOf));
      },
      () => null,
    );
    return () => {
      gone = true;
    };
  }, [api]);

  // The wheel goes on by one card at a time, and stands still under a hand or for someone who asked for less motion.
  // A late card's edge blinks from here too: one attribute every 750 ms. As an animation inside the turned wheel it
  // made the browser work out the page's styles on every frame.
  const edge = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (look !== 'wheel' || held || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = edge.current;
    const timer = setInterval(() => !document.hidden && setAt((n) => n + 1), STEP_MS);
    const blink = setInterval(() => el?.toggleAttribute('data-dim'), 750);
    return () => {
      clearInterval(timer);
      clearInterval(blink);
      el?.removeAttribute('data-dim');
    };
  }, [look, held]);

  if (!look) return null;
  const stats = top?.stats;
  const due = stats?.due ?? 0;
  const rows = (
    <dl className="up-rows">
      {(
        [
          ['Sent today', stats?.today],
          ['Last 7 days', stats?.week],
          ['Replies', stats?.replies],
          ['Follow-ups due', stats?.due],
        ] as const
      ).map(([name, n]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{n ?? '-'}</dd>
        </div>
      ))}
    </dl>
  );
  // Twice the same words, so the end of the tape runs into its beginning.
  const words = [0, 1].map((half) =>
    [0, 1].map((n) => (
      <span key={half + '-' + n} className="up-words">
        <b>UPLINK</b>
        {stats && (
          <>
            <span>{stats.today} TODAY</span>
            {due > 0 && <span className="up-late">{due} DUE</span>}
            <span>{stats.replies} REPLIES</span>
          </>
        )}
      </span>
    )),
  );
  return (
    <div ref={edge} className="up-edge" data-look={look} data-due={due > 0 || undefined}>
      <Link
        href="/outreach"
        onClick={onLeave}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
        aria-label={'UPLINK, your outreach log' + (due ? `, ${due} ${due === 1 ? 'follow-up' : 'follow-ups'} due` : '')}
        className="up-tab"
      >
        {look === 'wheel' ? (
          <>
            <b className="up-word">UPLINK</b>
            <span className="up-wheel" style={{ '--at': at } as CSSProperties}>
              <span className="up-turn">
                {Array.from({ length: FACES }, (_, i) => {
                  // The card this face carries: it changes on the far side, where nobody sees it.
                  const turns = Math.round((at - i) / FACES);
                  const card = cards[(i + turns * FACES + cards.length * FACES) % cards.length];
                  const off = Math.abs(i + turns * FACES - at);
                  return (
                    <span
                      key={i}
                      className="up-card"
                      data-off={Math.min(off, 3)}
                      data-late={card.due || undefined}
                      style={{ '--i': i } as CSSProperties}
                    >
                      <b>{card.mark}</b>
                      <span>
                        <strong>{card.name}</strong>
                        <small>{card.due ? 'Follow-up due' : card.about}</small>
                      </span>
                    </span>
                  );
                })}
              </span>
            </span>
            <i className="up-knob" />
            <span className="up-panel">{rows}</span>
          </>
        ) : look === 'tape' ? (
          <>
            <span className="up-panel">{rows}</span>
            <span className="up-tape">
              <span>{words}</span>
            </span>
          </>
        ) : (
          <>
            <span className="up-mouth">
              <span className="up-letter">
                {due > 0 && <i className="up-seal">{due}</i>}
                <span className="up-paper">
                  <strong>UPLINK</strong>
                  {rows}
                </span>
              </span>
            </span>
            <span className="up-plate">
              <b className="up-word">UPLINK</b>
            </span>
          </>
        )}
      </Link>
    </div>
  );
}
