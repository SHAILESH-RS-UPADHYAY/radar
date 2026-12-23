'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useApi } from '@/lib/hooks/use-api';

/**
 * The last line of NEEDS YOU: how many form questions are open, and the way to Preferences, where one answer covers
 * every later form. Nothing when none is open, or before migration 051.
 */
export function OpenQuestionsLink() {
  const api = useApi();
  const [open, setOpen] = useState(0);
  const load = useCallback(async () => {
    const r = await api('/api/settings/questions').catch(() => null);
    // A read that failed keeps the count it had.
    if (!r?.ok) return;
    const d = (await r.json().catch(() => null)) as { questions?: unknown[] } | null;
    // ponytail: reads the whole list for its length. Give the route a count when lists grow long.
    setOpen(d?.questions?.length || 0);
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads how many questions are open from the server
    void load();
    // You may have answered them in another tab.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);
  if (!open) return null;
  return (
    <Link
      href="/settings#open-questions"
      className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-phosphor/10 px-4 py-2 font-mono text-[10px] tracking-[0.18em] text-hud-amber transition-colors hover:bg-hud-amber/5"
    >
      <span>
        {open} OPEN {open === 1 ? 'QUESTION' : 'QUESTIONS'} FROM YOUR FORMS
      </span>
      <span className="text-dim">ANSWER ONCE IN PREFERENCES ▸</span>
    </Link>
  );
}
