'use client';

import { useAuth } from '@clerk/nextjs';
import { useCallback } from 'react';
import { KEY_EVENT, KEY_HEADER } from '@/lib/ai/providers';

const TOKEN_MS = 6_000;
// The retry after a 401 waits longer: a busy tab (several forms filling) can take a while to refresh the session.
const RETRY_TOKEN_MS = 20_000;
const GET_MS = 30_000;

const within = <T>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/**
 * fetch() for our own API routes that always carries a fresh Clerk session token.
 * The session cookie is short-lived and refreshed in the background; a request sent while it
 * is stale (e.g. after sitting in a file picker) would otherwise come back 401.
 * A token that never arrives (Clerk still booting) or a GET that never answers (cold function) used to
 * leave the dashboard loading forever: both are timed out, and a timed-out GET is tried once more.
 */
export function useApi() {
  const { getToken } = useAuth();
  return useCallback(
    async (input: string, init: RequestInit = {}) => {
      const isGet = !init.method || init.method.toUpperCase() === 'GET';
      const send = async (skipCache: boolean) => {
        const token = await within(
          getToken({ skipCache }).catch(() => null),
          skipCache ? RETRY_TOKEN_MS : TOKEN_MS,
          null,
        );
        const headers = new Headers(init.headers);
        if (token) headers.set('authorization', 'Bearer ' + token);
        // Only plain GETs get a deadline: POSTs (drafting answers, scans) may run for minutes on purpose.
        const signal = isGet && !init.signal ? AbortSignal.timeout(GET_MS) : init.signal;
        return fetch(input, { ...init, headers, signal });
      };
      // A gateway error (502/503: a deploy restarting, Bosch's answers on 2026-12-19) is tried twice more, after
      // 1.5 s and 4 s. The request never reached the app then, so sending it again does not repeat any work.
      const once = async () => {
        let res = await send(false);
        if (res.status === 401) res = await send(true);
        for (const wait of [1500, 4000]) {
          if (![502, 503].includes(res.status)) break;
          await new Promise((r) => setTimeout(r, wait));
          res = await send(false);
        }
        // The AI did not run because of this account's keys: AddKeyDialog says so, whichever page asked.
        const code = res.headers.get(KEY_HEADER);
        if (code)
          void res
            .clone()
            .json()
            .catch(() => ({}))
            .then((d) =>
              window.dispatchEvent(new CustomEvent(KEY_EVENT, { detail: { code, text: d.error || d.aiError } })),
            );
        return res;
      };
      if (!isGet) return once();
      try {
        return await once();
      } catch (err) {
        if ((err as Error)?.name !== 'TimeoutError') throw err;
        return once();
      }
    },
    [getToken],
  );
}
