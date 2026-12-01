'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

const HOUR = 3_600_000;

// Checked once a minute, so a page left open changes look on the hour too.
function subscribe(onChange: () => void) {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}

/** Hours since the epoch in the viewer's own time zone, so the look changes on their clock's hour. */
function localHour() {
  const now = new Date();
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / HOUR);
}

/**
 * Shows one footer look per hour, taking them in turn. The server always draws the first (it cannot know the
 * viewer's hour), and the viewer's own look replaces it right after hydration, below the fold.
 */
export function FooterRotator({ looks }: { looks: ReactNode[] }) {
  const slot = useSyncExternalStore(
    subscribe,
    () => localHour() % looks.length,
    () => 0,
  );
  return looks[slot];
}
