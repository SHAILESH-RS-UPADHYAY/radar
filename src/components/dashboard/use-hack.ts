'use client';

// ↯ HACK for every page that has jobs to apply to (the dashboard, Recon): it opens a job's form through the RADAR
// extension and hears what the extension reports about it. The page that uses it stays the one that answers a form's
// questions, so any page HACK starts from must mount this.
import { useEffect, useRef, useState } from 'react';
import type { Notice } from '@/components/hud/Toast';
import {
  adoptPage,
  answerPageQuestions,
  notNow,
  oneClickApply,
  rememberAnswer,
  reportLanded,
  saveSent,
} from '@/lib/apply/client';
import { isBoardUrl } from '@/lib/apply/employer';
import { oneByOne } from '@/lib/apply/turn';
import { useApi } from '@/lib/hooks/use-api';
import { onExtension, useExtension } from '@/lib/integrations/extension';
import type { MatchStatus } from '@/types';

export const SYNC_CHANNEL = 'radar:matches';
/** Every other open RADAR tab reloads its lists (the one that made the change already shows it). */
export const tellOtherTabs = () => {
  if (typeof BroadcastChannel === 'undefined') return;
  const c = new BroadcastChannel(SYNC_CHANNEL);
  c.postMessage('changed');
  c.close();
};

/** Indeed answers "Too Many Requests" when many of its listings open at once: its jobs open 8 s apart. */
let indeedNext = 0;
function indeedTurn(): number {
  const wait = Math.max(0, indeedNext - Date.now());
  indeedNext = Math.max(Date.now(), indeedNext) + 8_000;
  return wait;
}
// One job per company at a time, and a warning at a company's usual limit (Mistral takes 3 in 90 days, and RADAR opened
// two of its jobs at once, 2026-12-19): the second ↯ HACK within 20 s opens it anyway.
const openedAt = new Map<string, number>();
const askedAt = new Map<string, number>();
function companyCheck(company: string, appliedThere: number): string {
  const k = company.toLowerCase().trim();
  const now = Date.now();
  const why =
    appliedThere >= 3
      ? `you have applied to ${company} ${appliedThere} times, and many companies cap applications (Mistral: 3 in 90 days)`
      : now - (openedAt.get(k) || 0) < 30 * 60_000
        ? `a ${company} job is already open from the last 30 minutes`
        : '';
  if (why && now - (askedAt.get(k) || 0) > 20_000) {
    askedAt.set(k, now);
    return why;
  }
  openedAt.set(k, now);
  return '';
}
/** What HACK reads of a job. */
export interface HackJob {
  id: string;
  status: MatchStatus;
  job: {
    title: string;
    apply_url: string;
    form_url: string;
    resolved_url?: string | null;
    company: { name: string };
  };
}
/** The page's side of HACK. */
interface Desk {
  find: (id: string) => HackJob | undefined;
  /** An application to this same posting or role. */
  twin: (m: HackJob, url: string) => Pick<HackJob, 'job'> | undefined;
  /** How many applications this company has from you. */
  sentTo: (company: string) => number;
  setStatus: (ids: string[], status: MatchStatus, tailoredId?: string | null) => unknown;
  /** The posting is gone: off the page with it. */
  remove: (id: string) => void;
  reload: () => unknown;
  notify: (notice: Notice) => void;
  /** The job INFILTRATE shows, and its way to the next one. */
  current?: string;
  next?: () => void;
}

/** `extension` is null while the extension is not there; `notes` says why a job's HACK opened no tab, by match. */
export function useHack(desk: Desk) {
  // ↯ HACK (RADAR extension), one click: the form opens in a new tab at once while RADAR reads it and drafts the
  // answers; the extension fills it as soon as they arrive. You review it there and press the employer's Submit.
  const api = useApi();
  const extension = useExtension();
  // Why a job's HACK opened no tab, by match: the one notice at the top is replaced by the next click, so in a batch
  // the reason was gone before it could be read and the job looked skipped.
  const [hackNotes, setHackNotes] = useState<Record<string, string>>({});
  const hackTurn = useRef(oneByOne(800));
  const hackNow = (id: string) => hackTurn.current(() => openHack(id));
  /** True when a tab was asked for. */
  const openHack = async (id: string): Promise<boolean> => {
    const m = desk.find(id);
    if (!m) return false;
    const company = m.job.company.name;
    setHackNotes((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
    const stop = (text: string) => {
      desk.notify({ tone: 'info', text });
      setHackNotes((all) => ({ ...all, [id]: text }));
      return false;
    };
    // Applied is final: never filled or opened again.
    if (m.status === 'applied') return stop(`Already applied to ${company} · ${m.job.title}. Not opened.`);
    let url = m.job.form_url || m.job.resolved_url || m.job.apply_url;
    // A board job (Indeed, LinkedIn, 4dayweek…) applies through an account there: look for the same role on the
    // employer's own ATS first, where RADAR can fill it.
    if (isBoardUrl(url)) {
      desk.notify({ tone: 'info', text: `Looking for ${company}'s own careers page for this role…` });
      const found = await api('/api/apply/resolve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matchId: id }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (found?.url) url = found.url;
      // No employer page found: never open the board, whose Apply starts a sign-up (Himalayas, 4dayweek, Jobicy).
      // Indeed and LinkedIn stay yours to open by hand.
      else if (!/indeed\.|linkedin\.com/i.test(url))
        return stop(
          `${company}'s own page for this role was not found, and RADAR does not sign up on job boards. Open it yourself if you want it.`,
        );
    }
    // Applied to already, through this listing or another: never open it twice.
    const twin = desk.twin(m, url);
    if (twin) {
      void desk.setStatus([id], 'dismissed');
      return stop(
        `Already applied to this role (${twin.job.company.name} · ${twin.job.title}). Removed it from your list.`,
      );
    }
    // The server has the last word: it knows what another window sent, and whether the resume is still being tailored.
    const no = await notNow(api, id);
    if (no) {
      void desk.reload();
      return stop('Not opened. ' + no);
    }
    const limit = companyCheck(company, desk.sentTo(company));
    if (limit) return stop(`Not opened: ${limit}. Press ↯ HACK again within 20 s to open it anyway.`);
    if (!/^https:\/\//i.test(url || '')) return stop('Not opened: this job has no https link to its form.');
    const wait = /^https:\/\/([^/]+\.)?indeed\.[a-z.]+\//i.test(url) ? indeedTurn() : 0;
    if (wait) {
      desk.notify({
        tone: 'info',
        text: `Indeed limits how fast its pages open: ${company} opens in ${Math.ceil(wait / 1000)} s…`,
      });
      await new Promise((r) => setTimeout(r, wait));
    }
    desk.notify({ tone: 'info', text: `${company}'s form is opening in a new tab · your details fill in a second…` });
    void oneClickApply(api, { matchId: id, url, company });
    return true;
  };

  // What the extension reports from the form tab: filled, then applied (the employer confirmed, or you pressed
  // "I submitted it" in its panel). INFILTRATE's own panel shows the fill for its job, so the toast skips that one.
  const onExtensionEvent = useRef<Parameters<typeof onExtension>[0]>(() => {});
  useEffect(() => {
    onExtensionEvent.current = (e) => {
      // ↯ on a careers page RADAR did not open: take that tab over and fill it like any HACK.
      if (e.type === 'adopt' && e.tabId && e.page) {
        const page = e.page;
        desk.notify({ tone: 'info', text: `RADAR is taking over ${new URL(page.url).hostname} · reading the form…` });
        void adoptPage(api, e.tabId, page)
          .then((j) => desk.notify({ tone: 'info', text: `${j.company} · ${j.title}: filling in that tab.` }))
          .catch((err) => desk.notify({ tone: 'alert', text: 'RADAR could not take that page: ' + err.message }));
        return;
      }
      if (!e.matchId) return;
      // The form tab found questions RADAR could not read ahead: answer them (profile, AI, HUMANIZE) and send back.
      if (e.type === 'questions' && e.id && e.fields?.length) {
        const company = desk.find(e.matchId)?.job.company.name || 'RADAR';
        void answerPageQuestions(api, { matchId: e.matchId, id: e.id, fields: e.fields, company });
      }
      if (e.type === 'learn' && e.question && e.answer) {
        void rememberAnswer(api, e.question, e.answer, e.matchId, { type: e.fieldType, options: e.options });
        desk.notify({ tone: 'ok', text: `RADAR learned your answer to "${e.question.slice(0, 60)}".` });
      }
      // A job board's link led to the employer: from now on HACK opens (and reads ahead) that page directly.
      if (e.type === 'landed' && e.url)
        void reportLanded(api, e.matchId, e.url).then(
          (host) =>
            host &&
            desk.notify({ tone: 'info', text: `This job applies on ${host}. RADAR opens it there from now on.` }),
        );
      if (e.type === 'launched' && !e.ok) {
        desk.notify({ tone: 'alert', text: 'The extension could not open the form: ' + e.error });
        setHackNotes((all) => ({ ...all, [e.matchId!]: 'No tab opened: ' + e.error }));
      }
      if (e.type === 'gone') {
        // An expired posting leaves Discovery for good, so nobody spends another click on it.
        desk.notify({ tone: 'alert', text: 'That posting has expired: RADAR closed its tab and removed it.' });
        desk.remove(e.matchId);
        // The server opens the link itself; if it reads closed too, the job leaves every feed, not just yours.
        void api('/api/apply/gone', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ matchId: e.matchId }),
        });
      }
      if (e.type === 'filled' && desk.current !== e.matchId)
        desk.notify({
          tone: e.needs ? 'info' : 'ok',
          text: e.needs
            ? `Form filled · ${e.filled} fields · ${e.needs} required left for you. Answer in that tab: the 60 second clock starts after that.`
            : `Form filled · ${e.filled} fields. Read it in that tab: it is sent after 60 seconds unless it is held.`,
        });
      // You closed a tab RADAR opened: filled means you sent it (or had before), empty means not this job. Never again.
      // An application stays one either way.
      if (e.type === 'closed' && desk.find(e.matchId)?.status !== 'applied') {
        void desk.setStatus([e.matchId], e.filled ? 'applied' : 'dismissed', e.tailoredId ?? null);
        desk.notify({
          tone: 'info',
          text: e.filled
            ? 'Tab closed after filling · logged as applied.'
            : 'Tab closed with nothing filled · job dismissed. Undo it under C2 · OPS → DISMISSED.',
        });
        if (desk.current === e.matchId) desk.next?.();
      }
      if (e.type === 'applied') {
        // A page you adopted is not in this list yet: log it on the server, then reload so C2 · OPS shows it.
        if (!desk.find(e.matchId))
          void api('/api/vault', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids: [e.matchId], status: 'applied' }),
          }).then(() => (tellOtherTabs(), desk.reload()));
        else void desk.setStatus([e.matchId], 'applied', e.tailoredId ?? null);
        // The answers the form held as it went: kept for WHAT WAS SENT on its OPS card.
        if (e.sent?.length) void saveSent(api, e.matchId, e.sent);
        desk.notify({ tone: 'ok', text: 'Application confirmed · logged in C2 · OPS.' });
        if (desk.current === e.matchId) desk.next?.();
      }
    };
  });
  useEffect(() => onExtension((e) => onExtensionEvent.current(e)), []);

  return { extension, hack: hackNow, notes: hackNotes };
}
