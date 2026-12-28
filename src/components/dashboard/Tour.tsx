'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { SCAN_HOURS } from '@/lib/site';

// First-run tour of the dashboard: a spotlight on one control at a time. Starts by itself the first time an account
// opens the dashboard in this browser, and from /dashboard?tour=1 (onboarding's last button, "Replay the tour" in
// Preferences). It waits while `hold` is true (a scan on screen). A stop whose control is not on screen is skipped: a
// phone has MORE where a laptop has ZERO-DAY and PREFERENCES.
const STOPS: { target: string; title: string; text: string }[] = [
  {
    target: 'tabs',
    title: 'Your four rooms',
    // The short names: a phone's bar prints only these, and a laptop's full names have them in them but for BOOST.
    text: 'DISCOVER shows new matches. VAULT keeps the strong ones. BOOST, or OVERCLOCK, tailors your resume to one job. OPS tracks what you applied to.',
  },
  {
    target: 'scan',
    title: 'Scan now',
    text: `Scores every open job against your profile. RADAR also runs this by itself every ${SCAN_HOURS} hours.`,
  },
  {
    target: 'zeroday',
    title: 'Zero-Day',
    text: "Lines up today's best jobs and fills the forms one after another. LIVE FIRE sends each one after a 5 second countdown. DRY RUN sends nothing.",
  },
  {
    target: 'prefs',
    title: 'Preferences',
    text: 'Roles, cities, Gmail, the extension and your look all live here. Change them any time.',
  },
  {
    target: 'more',
    title: 'More',
    text: 'This button opens Zero-Day, Preferences and any section the bar below has no room for.',
  },
];

// The copy on screen: the sections are drawn twice, as a laptop's deck and as a phone's bar.
const find = (target: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)]
    .map((el) => el.getBoundingClientRect())
    .find((r) => r.width > 0) ?? null;

export function Tour({ hold = false }: { hold?: boolean }) {
  const { isLoaded, userId } = useAuth();
  const [at, setAt] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const decided = useRef(false);

  useEffect(() => {
    if (!isLoaded || hold || decided.current) return;
    decided.current = true;
    const q = new URLSearchParams(location.search);
    let wanted = q.get('tour') === '1';
    if (wanted) {
      q.delete('tour');
      history.replaceState(null, '', location.pathname + (q.size ? '?' + q : ''));
    }
    if (userId)
      try {
        const seen = 'radar:tour-seen:' + userId;
        if (!localStorage.getItem(seen)) wanted = true;
        localStorage.setItem(seen, '1');
      } catch {
        // storage blocked: the tour still runs from ?tour=1
      }
    if (!wanted) return;
    const start = setTimeout(() => setAt(0), 600); // let the dashboard settle first
    return () => clearTimeout(start);
  }, [isLoaded, userId, hold]);

  const go = useCallback((from: number) => {
    let i = from;
    while (i < STOPS.length && !find(STOPS[i].target)) i++;
    setAt(i < STOPS.length ? i : -1);
  }, []);

  useEffect(() => {
    if (at < 0) return;
    const place = () => {
      const r = find(STOPS[at].target);
      if (r) setRect(r);
      else go(at + 1);
    };
    place();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAt(-1);
      if (e.key === 'ArrowRight') go(at + 1);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [at, go]);

  if (at < 0 || !rect) return null;
  const stop = STOPS[at];
  // Only the stops this screen has are counted.
  const shown = STOPS.filter((s) => find(s.target));
  const last = shown[shown.length - 1] === stop;
  const pad = 6;
  const cardW = Math.min(340, window.innerWidth - 24);
  // About the tallest card: a title, four lines and the buttons.
  const cardH = 240;
  const under = rect.bottom + pad + 14;
  // A control as tall as the screen (the sections as a rail, or as a honeycomb on a short screen) has no room under
  // it or over it: the card stands beside it.
  const beside = under + cardH > window.innerHeight && rect.top - pad - 14 - cardH < 0;
  const left = beside
    ? Math.min(rect.right + pad + 14, window.innerWidth - cardW - 12)
    : Math.max(12, Math.min(rect.left + rect.width / 2 - cardW / 2, window.innerWidth - cardW - 12));
  // Otherwise the card goes under its control, or over it when the control is in the lower half (the phone's bar).
  const edge = beside
    ? { top: Math.max(12, Math.min(rect.top, window.innerHeight - cardH - 12)) }
    : rect.top > window.innerHeight / 2
      ? { bottom: window.innerHeight - rect.top + pad + 14 }
      : { top: under };

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label={'Tour: ' + stop.title}>
      {/* The spotlight: a hole whose shadow dims everything else. */}
      <div
        className="pointer-events-none absolute border border-phosphor transition-all duration-300"
        style={{
          left: rect.left - pad,
          top: rect.top - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
          boxShadow: '0 0 0 200vmax rgb(0 0 0 / 0.72), 0 0 24px rgb(var(--glow) / 0.5)',
        }}
      />
      <div
        className="hud-panel absolute border border-phosphor/60 bg-black p-5 transition-all duration-300"
        style={{ left, width: cardW, ...edge }}
      >
        <p className="font-mono text-label tracking-label text-phosphor-mid">
          TOUR {shown.indexOf(stop) + 1}/{shown.length}
        </p>
        <h2 className="mt-2 font-mono text-lg font-bold text-white">{stop.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-dim">{stop.text}</p>
        <div className="mt-4 flex items-center justify-between">
          <button
            onClick={() => setAt(-1)}
            className="font-mono text-label tracking-label text-dim transition-colors hover:text-phosphor"
          >
            SKIP
          </button>
          <button
            autoFocus
            onClick={() => go(at + 1)}
            className="bg-phosphor px-5 py-2 font-mono text-label font-bold tracking-label text-black transition-colors hover:bg-phosphor-hi"
          >
            {last ? 'DONE' : 'NEXT →'}
          </button>
        </div>
      </div>
    </div>
  );
}
