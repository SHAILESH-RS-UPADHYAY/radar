'use client';

// The RADAR · Auto-Fill extension (extension/ in this repo) talks to this page through window.postMessage:
// extension/radar-bridge.js relays between the page and the extension. No token or session ever leaves the page.

import { useEffect, useState } from 'react';
import type { FillPacket } from '@/lib/apply/bridge';
import type { SentAnswer } from '@/lib/apply/sent';

/** A question the extension read on an open form that RADAR could not read ahead. */
export interface PageQuestion {
  name: string;
  label: string;
  type: 'text' | 'email' | 'tel' | 'url' | 'textarea' | 'select' | 'multiselect';
  required: boolean;
  options?: string[];
}

export interface ExtensionEvent {
  /** learn: the field's kind and choices, for the answer bank. */
  fieldType?: string;
  options?: string[];
  type:
    | 'pong'
    | 'launched'
    | 'filled'
    | 'gone'
    | 'applied'
    | 'questions'
    | 'autopilot'
    | 'learn'
    | 'adopt'
    | 'landed'
    | 'closed';
  version?: string;
  /** pong: whether the extension is switched on. Absent from versions before 1.41. */
  on?: boolean;
  matchId?: string;
  tailoredId?: string | null;
  ok?: boolean;
  error?: string;
  filled?: number;
  needs?: number;
  /** questions: one request from the form tab, answered with armInExtension({ more: { id, … } }). */
  id?: number;
  fields?: PageQuestion[];
  /** autopilot: what a ZERO-DAY tab reached (ready = every check passed in DRY RUN), and why it parked. */
  state?: 'ready' | 'submitting' | 'parked';
  reasons?: string[];
  /** applied: what the form held as it was sent (question → answer), for WHAT WAS SENT in C2 · OPS. */
  sent?: SentAnswer[];
  /** applied: how the employer confirmed it. */
  confirmation?: { url: string; text: string } | null;
  /** learn: an answer you typed in the extension's panel, for RADAR to remember. */
  question?: string;
  answer?: string;
  /** adopt: you pressed the extension's icon on a careers page RADAR did not open; RADAR takes that tab over. */
  tabId?: number;
  page?: { url: string; title: string; heading: string; siteName: string; text: string };
  /** landed: the employer page a job board's link led to, in the form tab. */
  url?: string;
}

/**
 * What RADAR says once a form is filled, the same for HACK and INFILTRATE: both go out on the 60 second clock, or wait
 * for SEND NOW when RADAR declared something for you (a right to work, a consent) or the form had a CAPTCHA.
 */
export const filledNote = ({ filled = 0, needs = 0 }: Pick<ExtensionEvent, 'filled' | 'needs'>) =>
  needs
    ? `Form filled · ${filled} fields · ${needs} required left for you. Answer in that tab. Then it is sent after 60 seconds, or waits for SEND NOW if it holds a declaration.`
    : `Form filled · ${filled} fields. Read it in that tab: it is sent after 60 seconds, or waits for SEND NOW if it holds a declaration.`;

const send = (message: Record<string, unknown>) =>
  window.postMessage({ radar: 'app', ...message }, window.location.origin);

/** Listen to the extension; returns the unsubscribe function. */
export function onExtension(listener: (event: ExtensionEvent) => void): () => void {
  const handle = (e: MessageEvent) => {
    if (e.source !== window || e.origin !== window.location.origin || e.data?.radar !== 'ext') return;
    listener(e.data as ExtensionEvent);
  };
  window.addEventListener('message', handle);
  return () => window.removeEventListener('message', handle);
}

/** The installed extension's version, or null when it is not installed (answers within a moment of mounting). */
export function useExtension(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const off = onExtension((e) => e.type === 'pong' && setVersion(e.version || 'installed'));
    send({ type: 'ping' });
    return off;
  }, []);
  return version;
}

/** Whether the extension is switched on, live (its popup changes it too). Null until it says, and when it cannot. */
export function useExtensionOn(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const off = onExtension((e) => e.type === 'pong' && typeof e.on === 'boolean' && setOn(e.on));
    send({ type: 'ping' });
    return off;
  }, []);
  return on;
}

/** Switch the extension back on; useExtensionOn hears it when it is. */
export const turnOnExtension = () => send({ type: 'power', on: true });

/**
 * One click: the extension opens the form in a new tab at once. The answers can come with it, or a moment later
 * through armInExtension (the form loads while RADAR prepares them).
 */
export function launchInExtension(launch: {
  url: string;
  matchId: string;
  tailoredId: string | null;
  packet?: FillPacket;
  /** Fill this already-open tab (a page you adopted with the extension's icon) instead of opening a new one. */
  tabId?: number;
  /** ZERO-DAY: open in the background, run pre-flight and, unless dryRun, press the form's Submit. */
  auto?: { dryRun: boolean; consents: string[] };
}) {
  send({ type: 'launch', ...launch });
  // No answer at all means no live extension on this page (not installed, or cut off by an update): say so, through
  // the same 'launched' event every caller already shows, instead of leaving "opening…" on screen forever.
  let answered = false;
  const off = onExtension((e) => {
    if (e.type === 'launched' && e.matchId === launch.matchId) answered = true;
  });
  setTimeout(() => {
    off();
    if (!answered)
      window.postMessage(
        {
          radar: 'ext',
          type: 'launched',
          matchId: launch.matchId,
          ok: false,
          error: 'the RADAR extension did not answer. Reload this page (F5); if it repeats, reload the extension.',
        },
        window.location.origin,
      );
  }, 4000);
}

/** ZERO-DAY's controls in the extension. */
export const autopilotExtension = {
  /** On = START; off = PAUSE or KILL SWITCH (no tab may press Submit). */
  run: (on: boolean) => send({ type: 'switch', on }),
  /** Its tab to the front; the form opens again at `url` if that tab is gone. */
  focus: (matchId: string, url: string) => send({ type: 'focus', matchId, url }),
  close: (matchId: string) => send({ type: 'close', matchId }),
  badge: (count: number) => send({ type: 'badge', count }),
  schedule: (enabled: boolean, time: string) => send({ type: 'schedule', enabled, time }),
};

/** Your resume PDF for the extension to keep (on this computer only), so forms get it on every RADAR address. */
export function keepResumeInExtension(resume: { name: string; data: string }) {
  send({ type: 'resume', ...resume });
}

/** RADAR could not take the page you adopted: its tab says why instead of waiting for answers. */
export const adoptFailed = (tabId: number, error: string) => send({ type: 'adopt-failed', tabId, error });

/**
 * Answers for a launched form: a packet (merged with what the tab already has, so facts can come first and the AI's
 * answers later), the answers to questions the tab asked (`more`), or why there are none.
 */
export function armInExtension(arm: {
  matchId: string;
  tailoredId?: string | null;
  packet?: FillPacket;
  more?: { id: number; packet?: FillPacket; error?: string };
  error?: string;
}) {
  send({ type: 'arm', ...arm });
}
