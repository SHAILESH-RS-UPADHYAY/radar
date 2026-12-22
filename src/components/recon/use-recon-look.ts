'use client';

// The look chosen for Recon's inbox, and the way to change it. It is saved with the account. Until migration 047 it is
// kept in this browser, and goes to the account the first time a page finds the column there.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useApi } from '@/lib/hooks/use-api';
import { isReconLook, type ReconLook, type SavedLook } from '@/lib/scout/look';

const KEY = 'radar:recon-look';
/** Chosen since this tab was opened. Newer than `saved`: Back shows a page as it was rendered before the choice. */
let chosen: ReconLook | null = null;
const listeners = new Set<() => void>();

const kept = () => {
  try {
    const v = localStorage.getItem(KEY);
    return isReconLook(v) ? v : null;
  } catch {
    return null; // storage blocked
  }
};
const keep = (look: ReconLook | null) => {
  try {
    if (look) localStorage.setItem(KEY, look);
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice lasts as long as this tab.
  }
};
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

/** `look` is null only before the browser took over a page whose server could not know the choice. */
export function useReconLook({ look: saved, ready }: SavedLook) {
  const api = useApi();
  const look = useSyncExternalStore<ReconLook | null>(
    subscribe,
    () => chosen ?? saved ?? kept() ?? 'night',
    () => saved ?? (ready ? 'night' : null),
  );
  /** False: it could not be saved, and lasts until the page is loaded again. */
  const choose = useCallback(
    async (next: ReconLook) => {
      chosen = next;
      for (const changed of listeners) changed();
      if (!ready) {
        keep(next);
        return true;
      }
      const r = await api('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recon_look: next }),
      }).catch(() => null);
      if (r?.ok) keep(null);
      return !!r?.ok;
    },
    [api, ready],
  );
  useEffect(() => {
    const before = kept();
    if (!ready || !before) return;
    if (saved)
      keep(null); // the account has a look: this one is from before
    else if (!chosen) void choose(before);
  }, [ready, saved, choose]);
  return { look, choose };
}
