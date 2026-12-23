// ============================
// RADAR — the browser side of applying: ask RADAR for a form's answers, and pack them for the form
// ============================
// Used by INFILTRATE (FORM://INTERCEPT) and by ↯ HACK on the cards. Nothing here talks to the employer.

import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import type { useApi } from '@/lib/hooks/use-api';
import {
  adoptFailed,
  armInExtension,
  keepResumeInExtension,
  launchInExtension,
  type PageQuestion,
} from '@/lib/integrations/extension';
import type { FilledField } from './answers';
import type { History } from './history';
import type { HumanizeReport } from './humanize';
import type { SentAnswer } from './sent';
import { fillPacket, type FillPacket } from './bridge';

type Api = ReturnType<typeof useApi>;

/** POST /api/apply/prepare: the form RADAR read for this match, with every answer it could give. */
export interface Prepared {
  source: 'greenhouse' | 'lever' | 'workable' | 'standard' | 'page';
  /** The page with the form itself (Greenhouse embed, Lever /apply, Ashby /application, else the apply link). */
  formUrl: string;
  fields: FilledField[];
  model: string | null;
  aiError: string | null;
  /** The validate → fix loop on the written answers; null when the AI wrote none. */
  humanized: HumanizeReport | null;
  tailoredId: string | null;
  kitReady: boolean;
  /** The letter written for this job, and its PDF when the form has an upload for it. */
  coverLetter?: string | null;
  coverPdf?: { name: string; data: string } | null;
  /** Your years of experience (Preferences), for the extension's check of the JD on the page. */
  years?: number | null;
  /** You opt in to AI processing of applications (Application Kit): the extension pre-ticks those boxes. */
  aiConsent?: boolean;
  /** The form or the JD asks for no AI help: the sentence that says so, else ''. */
  noAi?: string;
  /** Your jobs and studies from the master resume, for a form that takes them as entries. */
  history?: History | null;
}

/**
 * A slow AI step gets `ms`, then one more try with the same time, then an error the form tab shows. The written answers
 * (drafted, then humanized) sat for 40-80 s+ with no end on Greenhouse and Ashby forms.
 */
export async function withRetry<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, what: string): Promise<T> {
  // A try that runs out of time is cancelled, so the retry never runs next to it on the server.
  const once = () => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      run(stop.signal),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => (stop.abort(), no(new Error(`${what} took over ${ms / 1000} s`))), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  return once().catch(() => once());
}

/** Read the posting's application form (or the questions given) and answer it; `draft: false` = facts only, fast. */
export async function prepareForm(
  api: Api,
  matchId: string,
  { signal, ...opts }: { draft?: boolean; fields?: PageQuestion[]; signal?: AbortSignal } = {},
): Promise<Prepared> {
  const send = () =>
    api('/api/apply/prepare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchId, ...opts }),
      signal,
    });
  // A dropped connection ("Failed to fetch", e.g. while a new deploy goes live) gets one more try.
  const res = await send().catch(() => new Promise<Response>((ok) => setTimeout(() => ok(send()), 2500)));
  const d = (await res.json().catch(() => ({}))) as Prepared & { error?: string };
  if (!res.ok) throw new Error(d.error || 'HTTP ' + res.status);
  return d;
}

/**
 * Why RADAR will not start this job's form now (lib/apply/start.ts), or null. Asked before a tab is opened; without an
 * answer in 4 s the tab opens, and the answers for its form ask the same again.
 */
export async function notNow(api: Api, matchId: string): Promise<string | null> {
  const res = await api('/api/apply/prepare', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ matchId, check: true }),
    signal: AbortSignal.timeout(4_000),
  }).catch(() => null);
  if (res?.status !== 409) return null;
  return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? null;
}

// Your uploaded resume PDF, kept on this computer only, so a form gets your real file when there is no tailored resume
// for the job: in this browser's Cache Storage for this address, and in the extension, which keeps it for every RADAR
// address (localhost, the live site). RADAR's server keeps only its text (see /privacy).
const RESUME_CACHE = 'radar-resume';
const RESUME_KEY = '/radar/resume.pdf';
/** Fired on window when a new resume PDF is kept, so a status line can refresh. */
const RESUME_KEPT = 'radar:resume-kept';
// The kept PDF belongs to the account that uploaded it: on a shared computer the next person to sign in must not see
// or send it. A copy kept before owners were recorded goes to the first account that reads it.
// ponytail: the extension still holds one PDF for the whole browser; it is replaced when the next account uploads.
const OWNER = 'x-owner';
const signedInId = (): string | null =>
  (window as unknown as { Clerk?: { user?: { id?: string } | null } }).Clerk?.user?.id ?? null;

/** The kept PDF, if it is this account's. */
async function keptResume(userId: string | null): Promise<Response | null> {
  if (!userId) return null;
  const cache = await caches.open(RESUME_CACHE);
  const kept = await cache.match(RESUME_KEY);
  if (!kept) return null;
  const owner = kept.headers.get(OWNER);
  if (owner) return owner === userId ? kept : null;
  const headers = new Headers(kept.headers);
  headers.set(OWNER, userId);
  await cache.put(RESUME_KEY, new Response(await kept.clone().blob(), { headers }));
  return kept;
}

export async function keepResumeFile(file: File): Promise<void> {
  // The extension's copy first, on its own: it is what forms get, on every RADAR address.
  keepResumeInExtension({ name: file.name, data: toBase64(await file.arrayBuffer()) });
  try {
    const headers = {
      'content-type': 'application/pdf',
      'x-file-name': encodeURIComponent(file.name),
      [OWNER]: signedInId() || '',
    };
    await (await caches.open(RESUME_CACHE)).put(RESUME_KEY, new Response(file, { headers }));
    window.dispatchEvent(new Event(RESUME_KEPT));
  } catch {
    // No Cache Storage here (a private window, a full disk): the extension's copy still serves every form.
  }
}

/** Give the extension the PDF kept here (a resume uploaded before it was installed). */
export async function shareKeptResume(): Promise<void> {
  try {
    const kept = await keptResume(signedInId());
    if (kept)
      keepResumeInExtension({
        name: (await keptResumeName(signedInId())) || 'Resume.pdf',
        data: toBase64(await kept.arrayBuffer()),
      });
  } catch {
    // nothing kept here
  }
}

/** The resume PDF kept in this browser, kept current as you upload: its name, null for none, undefined while reading. */
export function useKeptResume(): string | null | undefined {
  const { isLoaded, userId } = useAuth();
  const [name, setName] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded) return;
    const read = () => void keptResumeName(userId ?? null).then(setName);
    read();
    window.addEventListener(RESUME_KEPT, read);
    return () => window.removeEventListener(RESUME_KEPT, read);
  }, [isLoaded, userId]);
  return name;
}

/** This account's resume PDF kept in this browser: its file name, or null. */
async function keptResumeName(userId: string | null): Promise<string | null> {
  try {
    const kept = await keptResume(userId);
    return kept ? decodeURIComponent(kept.headers.get('x-file-name') || 'Resume.pdf') : null;
  } catch {
    return null;
  }
}

const toBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

/** The PDF for this job: the tailored one if OVERCLOCK made it, else the resume kept in this browser. */
async function resumeFor(api: Api, d: Prepared, company: string): Promise<FillPacket['resume']> {
  if (d.tailoredId) {
    const pdf = await api(`/api/overclock/${d.tailoredId}/pdf`);
    // The server names it "<your name> - <company>.pdf" (pdfFileName in src/lib/autopilot/overclock.ts).
    const name = /filename="([^"]+)"/.exec(pdf.headers.get('content-disposition') || '')?.[1];
    if (pdf.ok) return { name: name || `Resume - ${company}.pdf`, data: toBase64(await pdf.arrayBuffer()) };
  }
  try {
    const kept = await keptResume(signedInId());
    if (kept)
      return {
        name: decodeURIComponent(kept.headers.get('x-file-name') || 'Resume.pdf'),
        data: toBase64(await kept.arrayBuffer()),
      };
  } catch {
    // no Cache Storage: no PDF
  }
  return undefined;
}

/** The answers (with your edits) and the PDF, as the fill packet the extension and the bookmark read. */
export async function packForm(
  api: Api,
  d: Prepared,
  company: string,
  valueOf: (f: FilledField) => FilledField['value'] = (f) => f.value,
  extra: Pick<FillPacket, 'partial'> & { resume?: boolean } = {},
): Promise<FillPacket> {
  const resume = extra.resume === false ? undefined : await resumeFor(api, d, company);
  return fillPacket(
    company,
    d.fields.map((f) => ({ ...f, value: valueOf(f) })),
    resume,
    {
      // The questions RADAR read itself; on a form it could not read, the extension reads them all.
      asked: d.source === 'standard' ? [] : d.fields.map((f) => f.label),
      partial: extra.partial,
      ...(d.coverPdf ? { cover: d.coverPdf } : {}),
      ...(typeof d.years === 'number' ? { years: d.years } : {}),
      ...(d.aiConsent ? { aiConsent: true } : {}),
      ...(d.noAi ? { noAi: d.noAi } : {}),
      ...(d.history ? { history: d.history } : {}),
    },
  );
}

/**
 * ↯ HACK, one click. The form opens at once; your profile facts and the PDF reach it in about a second (no AI); the
 * AI's answers follow when they are drafted and humanized. A form RADAR could not read ahead (Ashby, company sites)
 * gets no AI pass here: the tab reads its real questions and asks for them (answerPageQuestions).
 * `draft` replaces the AI pass (INFILTRATE uses its own, so step 02 shows the log).
 */
export async function oneClickApply(
  api: Api,
  job: { matchId: string; url: string; company: string; tabId?: number },
  draft: (signal?: AbortSignal) => Promise<Prepared | null> = (signal) => prepareForm(api, job.matchId, { signal }),
): Promise<void> {
  const { matchId, company } = job;
  launchInExtension({ url: job.url, matchId, tailoredId: null, tabId: job.tabId });
  try {
    // Your facts take about a second. A server that hangs must not leave the form tab waiting with nothing said:
    // the answer memory once held this call for minutes (2026-12-23).
    const facts = await withRetry(
      (signal) => prepareForm(api, matchId, { draft: false, signal }),
      45_000,
      'reading the form',
    );
    const readAhead = facts.source !== 'standard';
    armInExtension({
      matchId,
      tailoredId: facts.tailoredId,
      packet: await packForm(api, facts, company, undefined, { partial: readAhead }),
    });
    if (!readAhead) return;
    const full = await withRetry(draft, 90_000, 'drafting the written answers');
    if (!full) throw new Error('the AI answers could not be drafted');
    armInExtension({ matchId, packet: await packForm(api, full, company, undefined, { resume: false }) });
  } catch (err) {
    armInExtension({
      matchId,
      error: 'RADAR could not prepare the answers: ' + (err instanceof Error ? err.message : err),
    });
  }
}

/**
 * The extension's icon on a careers page RADAR did not open: register the page as a job of yours, then run ↯ HACK in
 * that same tab. Submitting it logs it in C2 · OPS, and Gmail replies from that company are tracked like any other.
 */
export async function adoptPage(
  api: Api,
  tabId: number,
  page: { url: string; title: string; heading: string; siteName: string; text: string },
): Promise<{ matchId: string; company: string; title: string }> {
  const res = await api('/api/apply/adopt', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(page),
  }).catch(() => null);
  const d = ((await res?.json().catch(() => null)) || {}) as {
    matchId?: string;
    company?: string;
    title?: string;
    appliedAt?: string | null;
    error?: string;
  };
  if (!res?.ok || !d.matchId) {
    const why = !res
      ? 'the server did not answer'
      : res.status === 401
        ? 'sign in to RADAR first'
        : d.error || 'HTTP ' + res.status;
    adoptFailed(tabId, `RADAR could not take this page: ${why}. Then press the RADAR icon to try again.`);
    throw new Error(why);
  }
  const job = { matchId: d.matchId, company: d.company || 'RADAR', title: d.title || '' };
  // Applied before: the panel says when, and nothing is filled or sent again.
  if (d.appliedAt !== undefined) {
    const when = d.appliedAt
      ? new Date(d.appliedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
      : 'earlier';
    launchInExtension({ url: page.url, matchId: d.matchId, tailoredId: null, tabId });
    armInExtension({
      matchId: d.matchId,
      error: `Already applied to ${job.company} · ${job.title} (${when}). RADAR will not send it twice.`,
    });
    throw new Error(`you already applied to ${job.company} · ${job.title} (${when})`);
  }
  await oneClickApply(api, { ...job, url: page.url, tabId });
  return job;
}

/** A job board's link led to the employer's page in your browser: RADAR keeps it. Returns the page's host. */
export async function reportLanded(api: Api, matchId: string, url: string): Promise<string | null> {
  const res = await api('/api/apply/landed', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ matchId, url }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const d = (await res.json().catch(() => ({}))) as { host?: string };
  return d.host ?? null;
}

/** Remember an answer you gave in the extension's panel: every later form that asks the same question gets it. */
// One at a time: each save reads the kit and writes it back, so answers sent together (every answer you typed on a form
// is learned at once when it sends) overwrote each other and only the last one stayed.
let learning: Promise<unknown> = Promise.resolve();
export function rememberAnswer(
  api: Api,
  question: string,
  answer: string,
  matchId?: string,
  shape: { type?: string; options?: string[] } = {},
): Promise<void> {
  const save = learning.then(() =>
    api('/api/settings/learn', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, answer, matchId: matchId ?? undefined, ...shape }),
    }).catch(() => {}),
  );
  learning = save;
  return save.then(() => {});
}

/** What the form held when it was sent (the extension's snapshot): kept on the application for C2 · OPS. */
export async function saveSent(api: Api, matchId: string, answers: SentAnswer[]): Promise<void> {
  if (!answers.length) return;
  await api('/api/apply/sent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ matchId, answers }),
  }).catch(() => {});
}

/** The answers an application sent, or null when RADAR kept no record of them. */
export async function loadSent(api: Api, matchId: string): Promise<SentAnswer[] | null> {
  const res = await api('/api/apply/sent?matchId=' + encodeURIComponent(matchId));
  if (!res.ok) return null;
  return ((await res.json()) as { answers: SentAnswer[] | null }).answers;
}

/** Questions the form tab read (RADAR could not read them ahead): answered like any other, then sent back. */
export async function answerPageQuestions(
  api: Api,
  q: { matchId: string; id: number; fields: PageQuestion[]; company: string },
): Promise<void> {
  try {
    const d = await withRetry(
      (signal) => prepareForm(api, q.matchId, { fields: q.fields, signal }),
      45_000,
      'answering the questions',
    );
    // The letter's PDF goes along when the page asked for an upload (Ashby's "Cover Letter" field is read in the page).
    const cover = d.coverPdf ? { cover: d.coverPdf } : {};
    armInExtension({
      matchId: q.matchId,
      more: {
        id: q.id,
        packet: fillPacket(q.company, d.fields, undefined, { ...cover, ...(d.noAi ? { noAi: d.noAi } : {}) }),
      },
    });
  } catch (err) {
    armInExtension({ matchId: q.matchId, more: { id: q.id, error: err instanceof Error ? err.message : String(err) } });
  }
}
