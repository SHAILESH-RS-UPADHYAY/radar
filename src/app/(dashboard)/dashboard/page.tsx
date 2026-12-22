'use client';

import { AddApplied } from '@/components/dashboard/AddApplied';
import { DismissedList } from '@/components/dashboard/DismissedList';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { useRouter } from 'next/navigation';
import { UserButton, useUser } from '@clerk/nextjs';
import { AnimatePresence, motion } from 'framer-motion';
import { oneByOne } from '@/lib/apply/turn';
import { useApi } from '@/lib/hooks/use-api';
import { isBoardUrl } from '@/lib/apply/employer';
import { BootTrace } from '@/components/dashboard/BootTrace';
import { onExtension, useExtension } from '@/lib/integrations/extension';
import { jobKey } from '@/lib/scraper/utils';
import {
  adoptPage,
  answerPageQuestions,
  loadSent,
  oneClickApply,
  rememberAnswer,
  reportLanded,
  saveSent,
} from '@/lib/apply/client';
import { PER_COMPANY, isOpenApplication, type MatchStatus, type Stage } from '@/types';

type OpsLane = Stage | 'closed' | 'attention';
/** Each lane's colour: APPLIED is cyan, the pipeline warms up towards OFFER. */
const LANE_COLOR: Record<OpsLane, string> = {
  applied: '#22D3EE',
  screening: '#FACC15',
  interview: '#00FF41',
  offer: '#c792ea',
  rejected: '#FF5555',
  withdrawn: '#7B9481',
  closed: '#FF5555',
  attention: '#FF9F1C',
};
import { RadarLogo } from '@/components/hud/RadarLogo';
import { HudPanel, StatusLight } from '@/components/hud/Hud';
import { RouteSwitch, type Route } from '@/components/dashboard/RouteSwitch';
import { applyLane, postingKey, postingKeys } from '@/lib/apply/lane';
import { Toast, type Notice } from '@/components/hud/Toast';
import { OpsCard } from '@/components/dashboard/OpsCard';
import { OpsLedger } from '@/components/dashboard/OpsLedger';
import { LinkedInPanel, UpskillPanel } from '@/components/dashboard/CoachPanel';
import { DiscoveryCard } from '@/components/dashboard/DiscoveryCard';
import { VaultCard } from '@/components/dashboard/VaultCard';
import { FilterRail, QueryBar, useStoredFilters } from '@/components/dashboard/SignalFilters';
import {
  DEFAULT_FILTERS,
  LANES,
  applyFilters,
  askTooMuch,
  capCompany,
  capPerCompany,
  companyKey,
  signalFacets,
  type StatedExperience,
} from '@/lib/vault/filters';
import { OverclockCard } from '@/components/dashboard/OverclockCard';
import { ResumeArchive } from '@/components/dashboard/ResumeArchive';
import { RunPanel } from '@/components/dashboard/RunPanel';
import { ParkedPanel } from '@/components/autopilot/ParkedPanel';
import { TodayPanel } from '@/components/dashboard/TodayPanel';
import { ScanConsole, type ScanDone } from '@/components/dashboard/ScanConsole';
import { TailorPreview } from '@/components/dashboard/TailorPreview';
import { JobTerminal } from '@/components/dashboard/JobTerminal';
import { Modal } from '@/components/hud/Modal';
import { Tour } from '@/components/dashboard/Tour';
import { canonicalCity, cityAliases, isAnywhere, isCountry, placeFit } from '@/lib/geo/city-companies';
import {
  ACTION_STATUS,
  ACTIVE_STAGES,
  CLOSED_STAGES,
  STAGE_META,
  OVERCLOCK_MIN,
  opsSignals,
  postingClosed,
  timeAgo,
  todaysTen,
  type MatchAction,
  type MatchedJob,
  type TailoredSummary,
} from '@/components/dashboard/types';

type PrimaryTab = 'DISCOVERY' | 'VAULT' | 'OVERCLOCK' | 'OPS' | 'UPSKILL';
type Section = 'dream' | 'recommended' | 'startup';

interface VaultSettings {
  vault_min_score: number;
  auto_vault: boolean;
  last_matched_at: string | null;
  /** Comma-separated cities from Preferences; may include Remote. */
  location: string | null;
}

const VAULT_FILTERS_KEY = 'radar:vault-filters';
const DISCOVERY_FILTERS_KEY = 'radar:discovery-filters';
const STALE_MS = 48 * 3600_000;
const SYNC_CHANNEL = 'radar:matches';
/** Every other open RADAR tab reloads its lists (the one that made the change already shows it). */
const tellOtherTabs = () => {
  if (typeof BroadcastChannel === 'undefined') return;
  const c = new BroadcastChannel(SYNC_CHANNEL);
  c.postMessage('changed');
  c.close();
};

/** Where to look: everywhere (default), remote roles, the cities in Preferences, or one city. */
type Place = 'global' | 'remote' | 'mine' | `city:${string}`;

/** "London, England, United Kingdom / Remote" → "London"; null for remote, a country ("United States") or unknown. */
function mainCity(location: string | null): string | null {
  const first = (location || '')
    .split(/\s*(?:\/|;|\||·)\s*/)[0]
    .split(',')[0]
    .replace(/\s*\(.*$/, '')
    .trim();
  return first && !/^(remote|anywhere|worldwide|not specified|global|flexible)/i.test(first) && !isCountry(first)
    ? first
    : null;
}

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
// Ties keep one order on every load (by id): cards that swapped places between loads sent ↯ HACK to the wrong job.
const byScore = (a: MatchedJob, b: MatchedJob) => b.score - a.score || a.id.localeCompare(b.id);
const PAGE = 40;
/** Discovery opens with its strongest signals in a block of their own. */
const TOP = 10;
/** The employer a role counts against for PER_COMPANY (the same key the server uses). */
// GHOST MODE fills itself to this many roles from further pages (see ghostCount).
const GHOST_MIN = 200;
const companyOf = (m: MatchedJob) => capCompany(m.job.company.provider, m.job.id, m.job.company.name);

/**
 * The next PAGE cards of a list. With `more`, the server has more of the list: once every loaded card shows, the
 * button asks it for the next page.
 */
function ShowMore({
  left,
  onMore,
  more,
  busy,
}: {
  left: number;
  onMore: () => void;
  more?: () => void;
  busy?: boolean;
}) {
  if (left <= 0 && !more) return null;
  const fetch = left <= 0;
  return (
    <button
      type="button"
      onClick={fetch ? () => more?.() : onMore}
      disabled={busy}
      className="w-full border border-phosphor/30 py-3 font-mono text-[11px] font-bold tracking-[0.3em] text-phosphor transition-colors hover:bg-phosphor/10 active:scale-[0.99] disabled:opacity-60"
    >
      {fetch
        ? busy
          ? 'LOADING MORE MATCHES…'
          : 'LOAD MORE MATCHES'
        : `SHOW ${Math.min(left, PAGE)} MORE · ${left}${more ? '+' : ''} LEFT`}
    </button>
  );
}
const byRecent = (a: MatchedJob, b: MatchedJob) => (b.status_changed_at || '').localeCompare(a.status_changed_at || '');

/** Discovery's lane picker: DRAGNET (every lane at once) is the default, so no lane's jobs sit out of sight. */
type LaneTab = Section | 'all' | 'maybe' | 'ai';
const SECTIONS: { key: LaneTab; label: string; hint: string }[] = [
  { key: 'all', label: 'DRAGNET', hint: 'every lane at once' },
  { key: 'dream', label: 'DREAM', hint: 'your picked companies' },
  { key: 'recommended', label: 'RECOMMENDED', hint: 'best fits elsewhere' },
  { key: 'startup', label: 'STARTUPS', hint: 'early-stage teams' },
  // Jobs abroad whose posting says nothing about a visa or relocation (owner, 2026-12-20): kept out of the feed and GHOST.
  { key: 'maybe', label: 'MAYBE', hint: 'abroad, no visa stated' },
  // AI companies and AI roles (ai_feeds flag). Shown only when some job is tagged.
  { key: 'ai', label: 'AI', hint: 'AI companies and AI roles' },
];
/** What each Discovery filter held back, in the words the HIDDEN BY FILTERS panel shows. */
const HIDDEN_LABELS: Record<string, string> = {
  applied: 'Applied already',
  ancient: 'Posted too long ago',
  tooSenior: 'Asks more years than you have',
  overMaxYears: 'Over your max experience',
  internship: 'Internship',
  belowPayFloor: 'Pay under your floor',
  notAJobPage: 'Not a job page',
  sales: 'Sales track',
  abroad: 'Abroad (Vault)',
  citizensOnly: 'US citizens or clearance only',
  remoteElsewhere: 'Remote, one other country only',
};

function EmptyState({
  label,
  title,
  body,
  children,
}: {
  label: string;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <HudPanel label={label} status="IDLE" tone="idle" bodyClassName="px-6 py-16 text-center sm:py-20">
      <p className="font-mono text-4xl text-phosphor/25">[ ∅ ]</p>
      <p className="mt-5 font-mono text-lg font-bold tracking-wide text-white">{title}</p>
      <p className="mx-auto mt-2 max-w-md text-sm text-dim">{body}</p>
      {children}
    </HudPanel>
  );
}

function PageTitle({
  kicker,
  title,
  action,
  children,
}: {
  kicker?: string;
  title: string;
  /** Shown on the right of the title (e.g. INFILTRATE ALL). */
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {kicker && <p className="font-mono text-[11px] tracking-[0.35em] text-phosphor/70">{kicker}</p>}
        <h1 className="mt-2 font-mono text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</h1>
        {children && <p className="mt-2 text-sm text-dim">{children}</p>}
      </div>
      {action}
    </div>
  );
}

// The left column scrolls on its own when it is taller than the screen, and the job list stays put meanwhile.
/** A tab opened later than this after the last load fetches fresh cards; sooner, it shows the ones in memory. */
const TAB_FRESH_MS = 10 * 60_000;

// Below lg its panels join the page's own column (contents), so the ones marked AFTER_LIST can follow the list there
// instead of pushing it two screens down a phone. Until xl the header has a second row of tabs, so it sits lower.
const SIDEBAR =
  'space-y-5 max-lg:contents max-lg:space-y-0 lg:sticky lg:top-32 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-px xl:top-24 xl:max-h-[calc(100dvh-7rem)]';
/** A sidebar panel that reads after the list on phones and tablets. */
const AFTER_LIST = 'max-lg:order-1';

/** Preferences' gear spins from the click until the page opens (it waits on a server round trip). */
function GearHint() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      className={
        'inline-block transition-transform duration-300 group-hover:rotate-90' + (pending ? ' animate-spin' : '')
      }
    >
      ⚙
    </span>
  );
}

export default function DashboardPage() {
  const { user } = useUser();
  const api = useApi();
  // Every match loaded so far: your Vault and applications whole, Discovery and your alerts as far as LOAD MORE went.
  const [loaded, setMatches] = useState<MatchedJob[]>([]);
  // Discovery holds each company to its best PER_COMPANY new roles, one fewer per open application there; `matches` is
  // what the lists show, and each company's other roles wait behind "+N MORE FROM" (heldBack counts them).
  const { matches, heldBack } = useMemo(() => {
    const applications = new Map<string, number>();
    for (const m of loaded)
      if (m.status === 'applied' && isOpenApplication(m.stage))
        applications.set(companyOf(m), (applications.get(companyOf(m)) || 0) + 1);
    // MAYBE (jobs abroad) is capped on its own, so it never takes a company's slots in the main feed.
    const cap = (list: MatchedJob[]) =>
      capPerCompany(
        list.map((m) => ({ ...m, company: companyOf(m) })),
        applications,
      );
    const main = cap(loaded.filter((m) => m.status === 'new' && !m.maybe));
    const maybe = cap(loaded.filter((m) => m.status === 'new' && !!m.maybe));
    const kept = [...main.kept, ...maybe.kept];
    const hidden = main.hidden;
    const listed = new Set(kept.map((m) => m.id));
    return {
      matches: loaded.filter((m) => m.status !== 'new' || listed.has(m.id)),
      heldBack: Object.fromEntries(hidden) as Record<string, number>,
    };
  }, [loaded]);
  // Where Discovery and your alerts continue on the server (null: all loaded). `deep`: LOAD MORE ran since the last
  // full load, so a reload keeps what it brought.
  const [more, setMore] = useState<{ discovery: string | null; alerts: string | null }>({
    discovery: null,
    alerts: null,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const deep = useRef(false);
  const runAt = useRef<string | null | undefined>(undefined);
  // "+N MORE FROM": Discovery lists every loaded role of this one company (its capCompany key).
  const [focus, setFocus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // A loader is on screen while `loading`, and its data is on the way while `fetching`. bootTurn counts the loads since
  // the dashboard opened; BootTrace picks the loader from it (SCOPE first). loadedAt is when the data last came in.
  const [fetching, setFetching] = useState(true);
  const [bootTurn, setBootTurn] = useState(0);
  const loadingRef = useRef(true);
  const loadedAt = useRef(0);
  // Status and stage saves still on their way to the server. A reload waits for them, or it could read the old row
  // and undo a card you just moved (save a job, open THE VAULT straight away).
  const saving = useRef(new Set<Promise<unknown>>());
  const save = useCallback(
    (url: string, body: unknown) => {
      const req = api(url, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      saving.current.add(req);
      void req
        .then((r) => r.ok && tellOtherTabs())
        .catch(() => {})
        .finally(() => saving.current.delete(req));
      return req;
    },
    [api],
  );
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [vaultSettings, setVaultSettings] = useState<VaultSettings | null>(null);
  const [vaultFilters, setVaultFilters] = useStoredFilters(VAULT_FILTERS_KEY);
  const [discoveryFilters, setDiscoveryFilters] = useStoredFilters(DISCOVERY_FILTERS_KEY);
  const [opsQuery, setOpsQuery] = useState('');
  const [hiddenBy, setHiddenBy] = useState<Record<string, number>>({});
  const [seniority, setSeniority] = useState<{ years: number | null; hidden: number; applied: number }>({
    years: null,
    hidden: 0,
    applied: 0,
  });
  const [vaultExp, setVaultExp] = useState<Record<string, StatedExperience>>({});
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('DISCOVERY');
  // GHOST MODE (RADAR applies by itself) or MANUAL OVERRIDE (Indeed, LinkedIn, Workday, sites): one switch for every list.
  const [route, setRoute] = useState<Route>('auto');
  // Long lists render in pages: thousands of animated cards at once froze the tab.
  const [pageSize, setPageSize] = useState(PAGE);
  // A tab opens at its top, not wherever the last tab was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [primaryTab]);
  const [activeTab, setActiveTab] = useState<LaneTab>('all');
  // C2 · OPS: which stage's pill is open (APPLIED by default: the biggest pile).
  const [opsLane, setOpsLane] = useState<OpsLane>('applied');
  const [opsReady, setOpsReady] = useState(true);
  const [recon, setRecon] = useState<{ waiting: number | null } | null>(null);
  const [tailoredByJob, setTailoredByJob] = useState<Record<string, TailoredSummary>>({});
  const [overclockReady, setOverclockReady] = useState(true);
  const [engine, setEngine] = useState<{ name: string; model: string } | null | undefined>(undefined);
  const [tailoring, setTailoring] = useState<string[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [run, setRun] = useState<{ ids: string[]; i: number } | null>(null);
  const [place, setPlaceState] = useState<Place>('global');
  const [briefingId, setBriefingId] = useState<string | null>(null);
  const [pipeline, setPipeline] = useState<{ at: string | null; stale: boolean } | null>(null);
  const autoScanned = useRef(false);
  const closeNotice = useCallback(() => setNotice(null), []);

  /** Optimistic patch of one application in C2 · OPS, reverted if the server refuses. */
  const patchOps = useCallback(
    async (id: string, change: Partial<MatchedJob>, body: Record<string, unknown>, what: string) => {
      let before: Partial<MatchedJob> | undefined;
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          before = { stage: m.stage, stage_changed_at: m.stage_changed_at, notes: m.notes };
          return { ...m, ...change };
        }),
      );
      try {
        const res = await save('/api/ops', { id, ...body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      } catch (err) {
        setMatches((prev) => prev.map((m) => (m.id === id && before ? { ...m, ...before } : m)));
        setNotice({
          tone: 'alert',
          text: `Could not save the ${what}: ${err instanceof Error ? err.message : 'network error'}.`,
        });
      }
    },
    [save],
  );
  const setStage = useCallback(
    (id: string, stage: Stage) =>
      void patchOps(id, { stage, stage_changed_at: new Date().toISOString() }, { stage }, 'stage'),
    [patchOps],
  );
  const setNotes = useCallback(
    (id: string, notes: string) => void patchOps(id, { notes: notes.trim() || null }, { notes }, 'note'),
    [patchOps],
  );

  // Optimistic: move the cards now, and put exactly those cards back if the server says no.
  const setStatus = useCallback(
    async (ids: string[], status: MatchStatus, resumeVersionId: string | null = null) => {
      if (!ids.length) return;
      const now = new Date().toISOString();
      const before = new Map<string, Partial<MatchedJob>>();
      setMatches((prev) =>
        prev.map((m) => {
          if (!ids.includes(m.id) || m.status === status) return m;
          before.set(m.id, {
            status: m.status,
            auto_saved: m.auto_saved,
            stage: m.stage,
            stage_changed_at: m.stage_changed_at,
            applied_at: m.applied_at,
            resume_version_id: m.resume_version_id,
          });
          // Mirrors /api/vault: applying opens an application at 'applied', leaving 'applied' closes it.
          const ops =
            status === 'applied'
              ? {
                  stage: 'applied' as const,
                  stage_changed_at: now,
                  applied_at: now,
                  resume_version_id: resumeVersionId,
                }
              : { stage: null, stage_changed_at: null, applied_at: null, resume_version_id: null };
          return { ...m, status, auto_saved: status === 'saved' ? m.auto_saved : false, ...ops };
        }),
      );
      try {
        const res = await save('/api/vault', { ids, status, ...(resumeVersionId ? { resumeVersionId } : {}) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
      } catch (err) {
        console.warn('[VAULT] status update failed, reverting:', err);
        setMatches((prev) => prev.map((m) => (before.has(m.id) ? { ...m, ...before.get(m.id) } : m)));
        setNotice({ tone: 'alert', text: 'Could not save that change, so it was reverted. Check your connection.' });
      }
    },
    [save],
  );

  // One-time move of Vault/Applied lists that older versions kept in localStorage.
  useEffect(() => {
    if (!user?.id || loading) return;
    try {
      const savedKey = `radar_saved_${user.id}`;
      const appliedKey = `radar_applied_${user.id}`;
      const saved: string[] = JSON.parse(localStorage.getItem(savedKey) || '[]');
      const applied: string[] = JSON.parse(localStorage.getItem(appliedKey) || '[]');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing legacy localStorage to the server
      if (saved.length) void setStatus(saved, 'saved');
      if (applied.length) void setStatus(applied, 'applied');
      localStorage.removeItem(savedKey);
      localStorage.removeItem(appliedKey);
    } catch {
      // storage unavailable — nothing to migrate
    }
  }, [user?.id, loading, setStatus]);

  // Lets the RETRY button call the latest fetchMatches without fetchMatches referencing itself.
  const retryLoad = useRef<() => void>(() => {});
  const router = useRouter();
  const [noProfile, setNoProfile] = useState(false);
  const fetchMatches = useCallback(async () => {
    try {
      // A save that hangs holds the reload back 8s at most.
      await Promise.race([Promise.allSettled(saving.current), new Promise((r) => setTimeout(r, 8_000))]);
      const res = await api('/api/dashboard');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      // Signed in but never onboarded: nothing to scan yet, so go and build the profile first.
      if (data.hasProfile === false) {
        setNoProfile(true);
        router.replace('/onboarding');
        return;
      }
      const at: string | null = data.pipelineRunAt ?? null;
      // A new pipeline run closes jobs and moves scores, so pages LOAD MORE brought are stale: start over at page 1.
      if (at !== runAt.current) deep.current = false;
      runAt.current = at;
      if (deep.current) {
        // A reload reads the first page again: what LOAD MORE brought stays, and so does the place it reached. A scan
        // or a new pipeline run clears `deep` first, since every score changes with it.
        const fresh: MatchedJob[] = data.matches || [];
        const have = new Set(fresh.map((m) => m.id));
        setMatches((prev) => [...fresh, ...prev.filter((m) => m.status === 'new' && !have.has(m.id))]);
      } else {
        deep.current = false;
        listGen.current += 1;
        setMatches(data.matches || []);
        ghostFillFailed.current = false;
        setMore(data.more || { discovery: null, alerts: null });
        setSeniority({ years: data.years ?? null, hidden: data.tooSenior || 0, applied: data.alreadyApplied || 0 });
        setHiddenBy(data.hidden || {});
      }
      setVaultSettings(data.settings || null);
      setOpsReady(data.opsReady !== false);
      setRecon(data.recon ?? null);
      setPipeline({ at, stale: !at || Date.now() - Date.parse(at) > STALE_MS });
      loadedAt.current = Date.now();
    } catch (err) {
      console.warn('[DASHBOARD] load failed:', err);
      setNotice({
        tone: 'alert',
        text: 'Could not load your matches.',
        action: { label: 'RETRY', run: () => retryLoad.current() },
      });
    }
  }, [api, router]);

  // LOAD MORE: the next page of Discovery and of your alerts, added under what is loaded (best first on the server,
  // so nothing above it changes).
  // One page request at a time: the ref holds while React has not yet re-rendered with loadingMore.
  const moreOut = useRef(false);
  const ghostFillFailed = useRef(false);
  // Bumped by every full load: a page that comes back after one is from the old list and is dropped.
  const listGen = useRef(0);
  /** The next page of Discovery and your alerts (only Discovery's with `discoveryOnly`). False when it failed. */
  const loadMore = useCallback(
    async (discoveryOnly = false): Promise<boolean> => {
      const query = new URLSearchParams();
      if (more.discovery) query.set('discovery', more.discovery);
      if (more.alerts && !discoveryOnly) query.set('alerts', more.alerts);
      if (moreOut.current || !query.toString()) return true;
      const sent = more;
      const gen = listGen.current;
      moreOut.current = true;
      setLoadingMore(true);
      try {
        const res = await api('/api/dashboard?' + query);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (listGen.current !== gen) return true;
        deep.current = true;
        setMatches((prev) => {
          const have = new Set(prev.map((m) => m.id));
          return [...prev, ...((data.matches || []) as MatchedJob[]).filter((m) => !have.has(m.id))];
        });
        const next = data.more || { discovery: null, alerts: null };
        // Only Discovery was asked for: the alerts cursor stays where it was.
        setMore(discoveryOnly ? { discovery: next.discovery, alerts: sent.alerts } : next);
        setSeniority((s) => ({
          ...s,
          hidden: s.hidden + (data.tooSenior || 0),
          applied: s.applied + (data.alreadyApplied || 0),
        }));
        setHiddenBy((h) => {
          const sum = { ...h };
          for (const [k, n] of Object.entries((data.hidden || {}) as Record<string, number>))
            sum[k] = (sum[k] || 0) + n;
          return sum;
        });
      } catch (err) {
        console.warn('[DASHBOARD] load more failed:', err);
        setNotice({ tone: 'alert', text: 'Could not load more matches. Try again in a moment.' });
        return false;
      } finally {
        moreOut.current = false;
        setLoadingMore(false);
      }
      return true;
    },
    [api, more],
  );
  const hasMore = !!(more.discovery || more.alerts);

  // One request at a time: a load asked for while one is out waits on that same answer.
  const inFlight = useRef<Promise<void> | null>(null);
  const fetchFresh = useCallback(() => {
    if (!inFlight.current) {
      setFetching(true);
      inFlight.current = fetchMatches().finally(() => {
        inFlight.current = null;
        setFetching(false);
      });
    }
    return inFlight.current;
  }, [fetchMatches]);

  // A load you see (a tab opened, a scan finished, RETRY): the next loader takes its turn. With `fresh` it waits on new
  // data from the server; without, the cards already in memory show once it has played.
  const showLoad = useCallback(
    (fresh = true) => {
      if (!loadingRef.current) {
        loadingRef.current = true;
        setBootTurn((n) => n + 1);
        setLoading(true);
      }
      return fresh ? fetchFresh() : Promise.resolve();
    },
    [fetchFresh],
  );
  const endLoad = useCallback(() => {
    loadingRef.current = false;
    setLoading(false);
  }, []);
  // The tab already open does nothing. Any other one opens with a loader, and asks the server again only when the cards
  // are older than TAB_FRESH_MS: a full reload takes about 4s and 1 MB, too much for every tap.
  const openTab = useCallback(
    (next: PrimaryTab) => {
      if (next === primaryTab) return;
      setPrimaryTab(next);
      void showLoad(Date.now() - loadedAt.current > TAB_FRESH_MS);
    },
    [primaryTab, showLoad],
  );

  useEffect(() => {
    retryLoad.current = () => void showLoad();
  }, [showLoad]);

  const fetchTailored = useCallback(async () => {
    try {
      const res = await api('/api/overclock');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
      setOverclockReady(data.ready !== false);
      setEngine(data.engine ?? null);
      setTailoredByJob(Object.fromEntries((data.items as TailoredSummary[]).map((t) => [t.job_id, t])));
    } catch (err) {
      console.warn('[OVERCLOCK] list failed:', err);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void Promise.all([fetchFresh(), fetchTailored()]);
  }, [fetchFresh, fetchTailored]);

  // ANYWHERE on every visit (the owner's rule, Dec 2026): a remembered REMOTE once hid 530 jobs without a word.
  const setPlace = (next: Place) => setPlaceState(next);

  const fetchVaultExp = useCallback(async () => {
    try {
      const res = await api('/api/vault');
      if (!res.ok) return;
      const data = await res.json();
      if (data.experience) setVaultExp(data.experience);
    } catch (err) {
      console.warn('[VAULT] experience fetch failed:', err);
    }
  }, [api]);

  useEffect(() => {
    if (primaryTab === 'VAULT') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- async background load of JD experience
      void fetchVaultExp();
    }
  }, [primaryTab, fetchVaultExp]);

  /** Tailor the resume for one match; a projection that clears the Vault bar moves it to the Vault server-side. */
  const tailor = useCallback(
    async (matchId: string, force = false) => {
      setTailoring((t) => [...t, matchId]);
      try {
        const res = await api('/api/overclock', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ matchId, force }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
        setTailoredByJob((prev) => ({
          ...prev,
          [data.jobId]: {
            id: data.id,
            job_id: data.jobId,
            base_score: data.baseScore,
            projected_score: data.projectedScore,
            created_at: data.createdAt,
          },
        }));
        if (data.movedToVault) {
          setMatches((prev) => prev.map((m) => (m.id === matchId ? { ...m, status: 'saved', auto_saved: true } : m)));
        }
        setNotice({
          tone: 'ok',
          text:
            data.projectedScore !== null
              ? `Tailored · projected ${data.projectedScore}% (was ${data.baseScore}%).` +
                (data.movedToVault ? ' Moved to your Vault.' : '')
              : 'Tailored resume ready.',
        });
      } catch (err) {
        setNotice({ tone: 'alert', text: 'Overclock failed: ' + (err instanceof Error ? err.message : String(err)) });
      } finally {
        setTailoring((t) => t.filter((x) => x !== matchId));
      }
    },
    [api],
  );

  // A scan runs inside SCAN://LIVE, which streams each backend stage; each run gets a fresh console.
  const [scanRun, setScanRun] = useState(0);
  const handleScan = useCallback(() => {
    setScanning(true);
    setScanNote('');
    setScanRun((n) => n + 1);
  }, []);
  const onScanFinished = useCallback(
    (done: ScanDone) => {
      setScanning(false);
      if (!done.total) setScanNote(done.message || 'No matching jobs yet. The next pipeline run will bring some in.');
      else if (done.vaulted > 0) setPrimaryTab('VAULT');
      deep.current = false;
      void showLoad();
    },
    [showLoad],
  );
  const onScanFailed = useCallback((error: string) => {
    setScanning(false);
    setScanNote(error);
  }, []);
  const closeScan = useCallback(() => {
    setScanRun(0);
    setScanning(false);
    deep.current = false;
    void fetchFresh();
  }, [fetchFresh]);

  // First visit with an empty feed: scan once automatically.
  useEffect(() => {
    if (loading || noProfile || autoScanned.current || matches.length > 0) return;
    autoScanned.current = true;
    void handleScan();
  }, [loading, noProfile, matches.length, handleScan]);

  const onAction = (id: string, action: MatchAction) => void setStatus([id], ACTION_STATUS[action]);

  const myCities = (vaultSettings?.location || '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  const inMyCities = (m: MatchedJob) => {
    const fit = placeFit(myCities, m.job.location, m.job.work_type);
    return fit.kind === 'any' || fit.kind === 'city' || (fit.kind === 'remote' && fit.wanted);
  };
  const inPlace = (m: MatchedJob) => {
    if (place === 'global') return true;
    if (place === 'mine') return !myCities.length || inMyCities(m);
    if (place === 'remote') return placeFit(['Remote'], m.job.location, m.job.work_type).kind === 'remote';
    return placeFit([place.slice(5)], m.job.location, m.job.work_type).kind === 'city';
  };
  // Applications in C2 · OPS are always shown, wherever they are.
  const shown = place === 'global' ? matches : matches.filter((m) => m.status === 'applied' || inPlace(m));
  const hiddenByLocation = matches.length - shown.length;
  // The other cities your matches are in, busiest first: one click narrows the whole dashboard to one of them. A chip
  // counts what that click shows (the filter's own test), one city's names share a chip ("Bengaluru", "Bangalore
  // City"), and a city already under YOUR CITIES gets none. Before, "New York 94" opened 364 jobs (Dec 2026).
  const prefCities = vaultSettings?.location || '';
  const topCities = useMemo(() => {
    const yours = new Set(prefCities.split(',').map((c) => canonicalCity(c).toLowerCase()));
    const byFirstCity = new Map<string, { name: string; n: number }>();
    for (const m of matches) {
      const city = m.status === 'applied' ? null : mainCity(m.job.location);
      if (!city) continue;
      const name = canonicalCity(city);
      if (yours.has(name.toLowerCase())) continue;
      const t = byFirstCity.get(name.toLowerCase()) ?? { name, n: 0 };
      t.n += 1;
      byFirstCity.set(name.toLowerCase(), t);
    }
    // A job that names two cities is in both, so the busiest by first city are counted again with the filter's test.
    return [...byFirstCity.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, 12)
      .map(
        ({ name }) =>
          [
            name,
            matches.filter(
              (m) => m.status !== 'applied' && placeFit([name], m.job.location, m.job.work_type).kind === 'city',
            ).length,
          ] as const,
      )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [matches, prefCities]);
  // Every city in your preferences gets its own chip, even with no jobs yet (Mohali and Bangalore count once each).
  // "Remote" in your preferences is a work mode, not a city: the REMOTE button above covers it (as a chip it read 0).
  // "Worldwide" is everywhere: ANYWHERE covers it.
  const yourCities = [
    ...new Map(
      myCities.filter((c) => !/^remote$/i.test(c.trim()) && !isAnywhere(c)).map((c) => [cityAliases(c)[0], c]),
    ).values(),
  ].map(
    (city) =>
      [
        city,
        matches.filter(
          (m) => m.status !== 'applied' && placeFit([city], m.job.location, m.job.work_type).kind === 'city',
        ).length,
      ] as const,
  );
  const emptyCity = place.startsWith('city:') && yourCities.some(([c, n]) => 'city:' + c === place && n === 0);
  const placeLabel =
    place === 'global' ? 'ANYWHERE' : place === 'remote' ? 'REMOTE' : place === 'mine' ? 'MY CITIES' : place.slice(5);
  const briefing = briefingId ? (loaded.find((m) => m.id === briefingId) ?? null) : null;

  const available = shown.filter((m) => m.status === 'new' && !m.maybe);
  const maybeList = shown.filter((m) => m.status === 'new' && !!m.maybe);
  // The Vault shows only postings that are still open; one the company took down simply drops out.
  // A job RADAR auto-saved whose score fell under your bar leaves the Vault (the next scan moves it back to
  // Discovery for good); what you saved yourself stays.
  const bar = vaultSettings?.vault_min_score ?? 80;
  const applied = matches.filter((m) => m.status === 'applied').sort(byRecent);
  // Companies you already applied to sink to the bottom of the Vault (still there, just after fresh ones).
  const appliedAt = new Set(applied.map((m) => m.job.company.name.toLowerCase()));
  const sunk = (m: (typeof matches)[number]) => (appliedAt.has(m.job.company.name.toLowerCase()) ? 1 : 0);
  const saved = shown
    // A page you added yourself ("Your finds") is never listed as an open feed job, but it stays in your Vault.
    .filter(
      (m) =>
        m.status === 'saved' &&
        !postingClosed(m.job) &&
        !(m.auto_saved && m.score < bar) &&
        // A JD that asks for 3+ years when you have less (Capgemini's 10-15, Patrianna's 3+): RADAR's own saves leave.
        !(m.auto_saved && askTooMuch(vaultExp[m.job.id], seniority.years)),
    )
    .sort((a, b) => sunk(a) - sunk(b) || byScore(a, b));
  const laneCounts = signalFacets(saved, vaultFilters, vaultExp).lanes;
  const filteredSaved = applyFilters(saved, vaultFilters, vaultExp);
  const today = todaysTen(saved, undefined, sunk);
  const archived = applied.filter((m) => CLOSED_STAGES.includes(m.stage || 'applied'));
  const activeOps = applied.filter((m) => !CLOSED_STAGES.includes(m.stage || 'applied'));
  const laneOf = (key: LaneTab) =>
    key === 'maybe'
      ? maybeList
      : key === 'all'
        ? available
        : key === 'ai'
          ? available.filter((m) => m.ai)
          : available.filter((m) => m.section === key);
  const hasAi = loaded.some((m) => m.ai);
  const inLane = [...laneOf(activeTab)].sort(byScore);
  const discovery = applyFilters(inLane, discoveryFilters);
  // Companies whose other roles Discovery holds back, most first, and how often you applied to each.
  const appliedPerCompany = applied.reduce(
    (count, m) => count.set(companyKey(m.job.company.name), (count.get(companyKey(m.job.company.name)) || 0) + 1),
    new Map<string, number>(),
  );
  const heldList = Object.entries(heldBack).sort((a, b) => b[1] - a[1]);
  // OVERCLOCK: the Discovery jobs from 50% up to your bar, the ones a tailored resume can lift into the Vault.
  const candidates = shown
    .filter((m) => m.status === 'new' && !m.maybe && m.job.is_active && m.score >= OVERCLOCK_MIN && m.score < bar)
    .sort(byScore);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new view starts at its first page, with every company
  useEffect(() => (setPageSize(PAGE), setFocus(null)), [primaryTab, activeTab, route]);
  // A MAYBE job never goes to GHOST MODE: you decide on those yourself.
  const isAuto = (m: MatchedJob) => !m.maybe && applyLane(m.job).lane === 'auto';
  // MAYBE lists every job abroad whatever the pile: none of them is GHOST's.
  const pile = (list: MatchedJob[]) =>
    route === 'all' || activeTab === 'maybe' ? list : list.filter((m) => isAuto(m) === (route === 'auto'));
  const piles = (list: MatchedJob[]) => {
    const auto = list.filter(isAuto).length;
    return { auto, you: list.length - auto };
  };
  // "+N MORE FROM": every loaded role of one company, whatever the lane, pile, place or filters, best first.
  const focusList = focus
    ? loaded
        .filter((m) => m.status === 'new' && companyOf(m) === focus && !m.maybe === (activeTab !== 'maybe'))
        .sort(byScore)
    : [];
  const focused = focusList.length > 0;
  const showCompany = (company: string) => {
    setFocus(company);
    setPageSize(PAGE);
    window.scrollTo(0, 0);
  };
  // GHOST MODE opens with at least GHOST_MIN roles when the server has them: the first page (500, best first) held
  // about 100 after each company's share (2026-12-13), so further pages are asked for, one at a time, until the
  // GHOST pile (open roles, before the lane tab, place and filters) has GHOST_MIN or Discovery runs out. Only while
  // GHOST MODE is on screen and no full load is out. Pages count as LOAD MORE, so a reload keeps them. A failed page
  // stops it until the next full load; LOAD MORE still works.
  const ghostCount = matches.filter((m) => m.status === 'new' && m.job.is_active && isAuto(m)).length;
  const ghostOnScreen = primaryTab === 'DISCOVERY' && route === 'auto';
  useEffect(() => {
    if (!ghostOnScreen || loading || fetching || loadingMore || !more.discovery || ghostCount >= GHOST_MIN) return;
    if (ghostFillFailed.current) return;
    void loadMore(true).then((ok) => {
      if (!ok) ghostFillFailed.current = true;
    });
  }, [ghostOnScreen, loading, fetching, loadingMore, more.discovery, ghostCount, loadMore]);
  const discoveryShown = focused ? focusList : pile(discovery);
  // The strongest TOP open the list in a block of their own; the rest follow, best first. Each company's best card
  // carries "+N MORE FROM" when it has roles held back.
  const visible = discoveryShown.slice(0, pageSize);
  const top = focused ? [] : visible.slice(0, TOP);
  const rest = focused ? visible : visible.slice(TOP);
  const firstOfCompany = new Map<string, string>();
  for (const m of discoveryShown) if (!firstOfCompany.has(companyOf(m))) firstOfCompany.set(companyOf(m), m.id);
  const discoveryCard = (m: MatchedJob) => {
    const company = companyOf(m);
    const held = !focused && firstOfCompany.get(company) === m.id ? heldBack[company] || 0 : 0;
    return (
      <DiscoveryCard
        key={m.id}
        match={m}
        onAction={onAction}
        onOpen={setBriefingId}
        onInfiltrate={(id) => startRun([id])}
        onHack={extension ? hackNow : undefined}
        hackNote={hackNotes[m.id]}
        more={held ? { count: held, onShow: () => showCompany(company) } : undefined}
      />
    );
  };
  const savedShown = pile(filteredSaved);
  const candidatesShown = pile(candidates);
  // Skills the near-miss jobs keep asking for, most common first.
  const gapRadar = Object.entries(
    candidates
      .flatMap((m) => m.missing_skills)
      .reduce<Record<string, number>>((acc, skill) => {
        acc[skill] = (acc[skill] || 0) + 1;
        return acc;
      }, {}),
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const runMatch = run ? loaded.find((m) => m.id === run.ids[run.i]) : undefined;
  const startRun = (ids: string[]) => ids.length > 0 && setRun({ ids, i: 0 });
  const nextRun = () => {
    if (!run) return;
    if (run.i + 1 < run.ids.length) setRun({ ...run, i: run.i + 1 });
    else {
      setRun(null);
      if (run.ids.length > 1) setNotice({ tone: 'ok', text: 'INFILTRATE queue complete.' });
    }
  };
  const onApplied = (matchId: string, resumeVersionId: string | null) => {
    void setStatus([matchId], 'applied', resumeVersionId);
    setNotice({
      tone: 'ok',
      text: 'Logged in C2 · OPS' + (resumeVersionId ? ' with the tailored resume attached.' : '.'),
    });
    nextRun();
  };

  // ↯ HACK (RADAR extension), one click: the form opens in a new tab at once while RADAR reads it and drafts the
  // answers; the extension fills it as soon as they arrive. You review it there and press the employer's Submit.
  const extension = useExtension();
  // Why a job's HACK opened no tab, by match: the one notice at the top is replaced by the next click, so in a batch
  // the reason was gone before it could be read and the job looked skipped.
  const [hackNotes, setHackNotes] = useState<Record<string, string>>({});
  const hackTurn = useRef(oneByOne(800));
  const hackNow = (id: string) => hackTurn.current(() => openHack(id));
  /** True when a tab was asked for. */
  const openHack = async (id: string): Promise<boolean> => {
    const m = loaded.find((x) => x.id === id);
    if (!m) return false;
    const company = m.job.company.name;
    setHackNotes((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)));
    const stop = (text: string) => {
      setNotice({ tone: 'info', text });
      setHackNotes((all) => ({ ...all, [id]: text }));
      return false;
    };
    // Applied is final: never filled or opened again.
    if (m.status === 'applied') return stop(`Already applied to ${company} · ${m.job.title}. Not opened.`);
    let url = m.job.form_url || m.job.resolved_url || m.job.apply_url;
    // A board job (Indeed, LinkedIn, 4dayweek…) applies through an account there: look for the same role on the
    // employer's own ATS first, where RADAR can fill it.
    if (isBoardUrl(url)) {
      setNotice({ tone: 'info', text: `Looking for ${company}'s own careers page for this role…` });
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
    // The same posting already applied to (another lane, an alert that linked it differently): never open it twice.
    const key = postingKey(url);
    const role = jobKey(m.job.company.name, m.job.title);
    const twin = applied.find(
      (a) =>
        a.id !== id && ((key && postingKeys(a.job).includes(key)) || jobKey(a.job.company.name, a.job.title) === role),
    );
    if (twin) {
      void setStatus([id], 'dismissed');
      return stop(
        `Already applied to this role (${twin.job.company.name} · ${twin.job.title}). Removed it from your list.`,
      );
    }
    // ponytail: counts every application to the company, not the last 90 days (the list carries no applied date).
    const limit = companyCheck(company, applied.filter((a) => a.job.company.name === company).length);
    if (limit) return stop(`Not opened: ${limit}. Press ↯ HACK again within 20 s to open it anyway.`);
    if (!/^https:\/\//i.test(url || '')) return stop('Not opened: this job has no https link to its form.');
    const wait = /^https:\/\/([^/]+\.)?indeed\.[a-z.]+\//i.test(url) ? indeedTurn() : 0;
    if (wait) {
      setNotice({
        tone: 'info',
        text: `Indeed limits how fast its pages open: ${company} opens in ${Math.ceil(wait / 1000)} s…`,
      });
      await new Promise((r) => setTimeout(r, wait));
    }
    setNotice({ tone: 'info', text: `${company}'s form is opening in a new tab · your details fill in a second…` });
    void oneClickApply(api, { matchId: id, url, company });
    return true;
  };

  // OVERCLOCK's one click: tailor the resume for this job when it has none yet, then HACK it. The prepared form picks
  // up the tailored resume (prepareForm returns its id), and the application records which version went out.
  const tailorAndHack = async (id: string) => {
    const m = loaded.find((x) => x.id === id);
    if (m && !tailoredByJob[m.job.id]) await tailor(id);
    await hackNow(id);
  };

  // What the extension reports from the form tab: filled, then applied (the employer confirmed, or you pressed
  // "I submitted it" in its panel). INFILTRATE's own panel shows the fill for its job, so the toast skips that one.
  const onExtensionEvent = useRef<Parameters<typeof onExtension>[0]>(() => {});
  useEffect(() => {
    onExtensionEvent.current = (e) => {
      // ↯ on a careers page RADAR did not open: take that tab over and fill it like any HACK.
      if (e.type === 'adopt' && e.tabId && e.page) {
        const page = e.page;
        setNotice({ tone: 'info', text: `RADAR is taking over ${new URL(page.url).hostname} · reading the form…` });
        void adoptPage(api, e.tabId, page)
          .then((j) => setNotice({ tone: 'info', text: `${j.company} · ${j.title}: filling in that tab.` }))
          .catch((err) => setNotice({ tone: 'alert', text: 'RADAR could not take that page: ' + err.message }));
        return;
      }
      if (!e.matchId) return;
      // The form tab found questions RADAR could not read ahead: answer them (profile, AI, HUMANIZE) and send back.
      if (e.type === 'questions' && e.id && e.fields?.length) {
        const company = loaded.find((m) => m.id === e.matchId)?.job.company.name || 'RADAR';
        void answerPageQuestions(api, { matchId: e.matchId, id: e.id, fields: e.fields, company });
      }
      if (e.type === 'learn' && e.question && e.answer) {
        void rememberAnswer(api, e.question, e.answer, e.matchId, { type: e.fieldType, options: e.options });
        setNotice({ tone: 'ok', text: `RADAR learned your answer to "${e.question.slice(0, 60)}".` });
      }
      // A job board's link led to the employer: from now on HACK opens (and reads ahead) that page directly.
      if (e.type === 'landed' && e.url)
        void reportLanded(api, e.matchId, e.url).then(
          (host) =>
            host && setNotice({ tone: 'info', text: `This job applies on ${host}. RADAR opens it there from now on.` }),
        );
      if (e.type === 'launched' && !e.ok) {
        setNotice({ tone: 'alert', text: 'The extension could not open the form: ' + e.error });
        setHackNotes((all) => ({ ...all, [e.matchId!]: 'No tab opened: ' + e.error }));
      }
      if (e.type === 'gone') {
        // An expired posting leaves Discovery for good, so nobody spends another click on it.
        setNotice({ tone: 'alert', text: 'That posting has expired: RADAR closed its tab and removed it.' });
        setMatches((all) => all.filter((m) => m.id !== e.matchId));
        // The server opens the link itself; if it reads closed too, the job leaves every feed, not just yours.
        void api('/api/apply/gone', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ matchId: e.matchId }),
        });
      }
      if (e.type === 'filled' && runMatch?.id !== e.matchId)
        setNotice({
          tone: e.needs ? 'info' : 'ok',
          text: `Form filled · ${e.filled} fields${e.needs ? ` · ${e.needs} required left for you` : ''}. Review it in that tab and press Submit.`,
        });
      // You closed a tab RADAR opened: filled means you sent it (or had before), empty means not this job. Never again.
      if (e.type === 'closed') {
        void setStatus([e.matchId], e.filled ? 'applied' : 'dismissed', e.tailoredId ?? null);
        setNotice({
          tone: 'info',
          text: e.filled
            ? 'Tab closed after filling · logged as applied.'
            : 'Tab closed with nothing filled · job dismissed. Undo it under C2 · OPS → DISMISSED.',
        });
        if (runMatch?.id === e.matchId) nextRun();
      }
      if (e.type === 'applied') {
        // A page you adopted is not in this list yet: log it on the server, then reload so C2 · OPS shows it.
        if (!loaded.some((m) => m.id === e.matchId))
          void api('/api/vault', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids: [e.matchId], status: 'applied' }),
          }).then(() => (tellOtherTabs(), fetchMatches()));
        else void setStatus([e.matchId], 'applied', e.tailoredId ?? null);
        // The answers the form held as it went: kept for WHAT WAS SENT on its OPS card.
        if (e.sent?.length) void saveSent(api, e.matchId, e.sent);
        setNotice({ tone: 'ok', text: 'Application confirmed · logged in C2 · OPS.' });
        if (runMatch?.id === e.matchId) nextRun();
      }
    };
  });
  useEffect(() => onExtension((e) => onExtensionEvent.current(e)), []);

  // C2 · OPS stays current without a reload: coming back to this tab reads the lists again, and so does a change made
  // in another RADAR tab (a form submitted from the extension reports to the tab that opened it, not to this one).
  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      if (Date.now() - last < 5_000) return;
      last = Date.now();
      void fetchMatches();
    };
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SYNC_CHANNEL);
    if (channel) channel.onmessage = () => ((last = 0), refresh());
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      channel?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [fetchMatches]);

  const minScore = vaultSettings?.vault_min_score ?? 80;
  const TABS: { key: PrimaryTab; label: string; short: string; count: number | null }[] = [
    { key: 'DISCOVERY', label: 'DISCOVERY', short: 'DISCOVER', count: available.length },
    { key: 'VAULT', label: 'THE VAULT', short: 'VAULT', count: saved.length },
    { key: 'OVERCLOCK', label: 'OVERCLOCK', short: 'BOOST', count: candidates.length },
    { key: 'OPS', label: 'C2 · OPS', short: 'OPS', count: activeOps.length },
    { key: 'UPSKILL', label: 'LEVEL UP', short: 'LEVEL', count: null },
  ];
  const autoVault = vaultSettings?.auto_vault !== false;

  const scanButton = (
    <button
      data-tour="scan"
      onClick={handleScan}
      disabled={scanning}
      aria-label={scanning ? 'Scanning' : 'Scan now'}
      className="flex shrink-0 items-center gap-2 bg-phosphor px-4 py-2 font-mono text-[11px] font-bold tracking-[0.2em] whitespace-nowrap text-black shadow-[0_0_18px_rgb(var(--glow)/0.3)] transition-colors hover:bg-phosphor-hi disabled:cursor-wait disabled:bg-phosphor/40 max-sm:px-3"
    >
      {scanning && <span className="h-3 w-3 animate-spin rounded-full border-2 border-black/30 border-t-black" />}
      {/* A phone's header has room for one word: there the button reads SCAN in both states. */}
      SCAN<span className="max-sm:hidden">{scanning ? 'NING' : ' NOW'}</span>
    </button>
  );

  // How strong today's new signals are, for the Discovery rail.
  const quality = [
    {
      label: 'STRONG',
      hint: minScore + '+',
      count: available.filter((m) => m.score >= minScore).length,
      bar: 'bg-phosphor',
    },
    {
      label: 'NEAR MISS',
      hint: OVERCLOCK_MIN + '-' + (minScore - 1),
      count: available.filter((m) => m.score >= OVERCLOCK_MIN && m.score < minScore).length,
      bar: 'bg-hud-amber',
    },
    {
      label: 'WEAK',
      hint: '<' + OVERCLOCK_MIN,
      count: available.filter((m) => m.score < OVERCLOCK_MIN).length,
      bar: 'bg-dim',
    },
  ];
  const vaultStats = [
    ['IN VAULT', String(saved.length)],
    ['AUTO-SAVED', String(saved.filter((m) => m.auto_saved).length)],
    ['BEST MATCH', saved.length ? saved[0].score + '%' : '—'],
    ['APPLIED', String(applied.length)],
  ];

  const tunePanel = (
    <HudPanel label="TUNE://MATCHES" tone="idle" bodyClassName="p-5">
      <p className="text-sm leading-relaxed text-dim">
        Target roles and confirmed skills sharpen every score. Change them any time; the next scan uses them.
      </p>
      <Link
        href="/settings"
        className="mt-4 block border border-phosphor/40 py-2.5 text-center font-mono text-[11px] font-bold tracking-[0.2em] text-phosphor transition-colors hover:bg-phosphor/10"
      >
        OPEN PREFERENCES →
      </Link>
    </HudPanel>
  );

  return (
    <div className="relative min-h-screen bg-void">
      <Tour hold={loading || noProfile || scanRun > 0} />
      <div className="hud-grid pointer-events-none fixed inset-0" aria-hidden="true" />
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgb(var(--glow)/0.07),transparent_65%)]"
        aria-hidden="true"
      />

      <header className="sticky top-0 z-40 border-b border-phosphor/15 bg-black/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/" aria-label="RADAR home" className="transition-opacity hover:opacity-85">
            <RadarLogo />
          </Link>

          {/* One row from xl up; below it the tabs get a row of their own (they wrapped and spilled off an iPad). */}
          <nav
            data-tour="tabs"
            className="hidden items-center border border-phosphor/20 xl:flex"
            aria-label="Dashboard sections"
          >
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => openTab(t.key)}
                aria-current={primaryTab === t.key ? 'page' : undefined}
                className={
                  'px-4 py-2 font-mono text-[11px] font-bold tracking-[0.2em] whitespace-nowrap transition-colors ' +
                  (primaryTab === t.key ? 'bg-phosphor text-black' : 'text-dim hover:text-phosphor')
                }
              >
                {t.label} {t.count !== null && <span className="opacity-60">{t.count}</span>}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              data-tour="zeroday"
              href="/zero-day"
              title="ZERO-DAY: today's jobs filled and checked one after another"
              className="hidden border border-phosphor/20 px-3 py-2 font-mono text-[11px] tracking-[0.2em] whitespace-nowrap text-dim transition-colors hover:border-phosphor/60 hover:text-phosphor md:inline-block"
            >
              ◈ ZERO-DAY
            </Link>
            {/* Recon (flag scout) only when it is on for you; phones get it in the section row below. */}
            {recon && (
              <Link
                href="/recon"
                title="RECON: jobs your saved searches found, waiting for your yes or no"
                aria-label={recon.waiting ? `Recon, ${recon.waiting} new` : 'Recon'}
                className="hidden items-center gap-2 border border-phosphor/20 px-3 py-2 font-mono text-[11px] tracking-[0.2em] whitespace-nowrap text-dim transition-colors hover:border-phosphor/60 hover:text-phosphor md:inline-flex"
              >
                ◎ RECON
                {!!recon.waiting && (
                  <span className="bg-phosphor px-1.5 text-[10px] font-bold tracking-normal text-black tabular-nums">
                    {recon.waiting}
                  </span>
                )}
              </Link>
            )}
            {/* The word goes where the row is tight: phones, and beside the tabs until 2xl. */}
            <Link
              data-tour="prefs"
              href="/settings"
              aria-label="Preferences"
              className="group flex items-center gap-2 border border-phosphor/20 px-3 py-2 font-mono text-[11px] tracking-[0.2em] whitespace-nowrap text-dim transition-colors hover:border-phosphor/60 hover:text-phosphor"
            >
              <GearHint />
              <span className="hidden sm:inline xl:max-2xl:hidden">PREFERENCES</span>
            </Link>
            {scanButton}
            <UserButton
              appearance={{ elements: { userButtonAvatarBox: 'h-8 w-8 rounded-none border border-phosphor/40' } }}
            />
          </div>
        </div>

        {/* Five sections (six with Recon below md) in one row: the name over its count, so every tab is the same height on a phone. */}
        <nav
          data-tour="tabs"
          className={
            'grid border-t border-phosphor/10 xl:hidden ' + (recon ? 'grid-cols-6 md:grid-cols-5' : 'grid-cols-5')
          }
          aria-label="Dashboard sections"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => openTab(t.key)}
              aria-current={primaryTab === t.key ? 'page' : undefined}
              className={
                'flex flex-col items-center gap-0.5 py-2 font-mono text-[10px] leading-tight font-bold ' +
                (recon ? 'tracking-[0.02em] md:tracking-[0.12em] ' : 'tracking-[0.12em] ') +
                (primaryTab === t.key ? 'bg-phosphor text-black' : 'text-dim')
              }
            >
              {t.short}
              <span className="font-normal tabular-nums opacity-70">{t.count ?? 'UP'}</span>
            </button>
          ))}
          {recon && (
            <Link
              href="/recon"
              aria-label={recon.waiting ? `Recon, ${recon.waiting} new` : 'Recon'}
              className="flex flex-col items-center gap-0.5 py-2 font-mono text-[10px] leading-tight font-bold tracking-[0.02em] text-dim md:hidden"
            >
              RECON
              <span className={'font-normal tabular-nums ' + (recon.waiting ? 'text-phosphor' : 'opacity-70')}>
                {recon.waiting ?? '—'}
              </span>
            </Link>
          )}
        </nav>
      </header>

      <div className="relative border-b border-phosphor/10 bg-black/50">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 font-mono text-[10px] tracking-[0.2em] text-dim max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-1.5 sm:px-6 lg:px-10">
          <StatusLight tone={scanning ? 'warn' : 'ok'}>{scanning ? 'SCANNING' : 'LINK ACTIVE'}</StatusLight>
          <span>
            LAST SCAN{' '}
            <span className="text-phosphor/80">{timeAgo(vaultSettings?.last_matched_at ?? null) ?? 'never'}</span>
          </span>
          <span>
            AUTO-VAULT <span className="text-phosphor/80">{autoVault ? '≥ ' + minScore + '%' : 'OFF'}</span>
          </span>
          <span>
            SIGNALS <span className="text-phosphor/80">{matches.length}</span>
          </span>
          {pipeline && (
            <span className="max-sm:col-span-2">
              JOBS REFRESHED{' '}
              <span className={pipeline.stale ? 'text-hud-amber' : 'text-phosphor/80'}>
                {pipeline.at ? timeAgo(pipeline.at) : 'never'}
              </span>
            </span>
          )}
          {user?.firstName && (
            <span className="ml-auto hidden sm:inline">
              OPERATOR <span className="text-phosphor/80">{user.firstName.toUpperCase()}</span>
            </span>
          )}
        </div>
      </div>

      {pipeline?.stale && (
        <div className="relative border-b border-hud-amber/30 bg-hud-amber/[0.06]">
          <p className="mx-auto max-w-[1440px] px-4 py-2.5 font-mono text-[11px] leading-relaxed text-hud-amber sm:px-6 lg:px-10">
            ⚠ PIPELINE://STALE · jobs were {pipeline.at ? 'last refreshed ' + timeAgo(pipeline.at) : 'never refreshed'}.
            SCAN only re-scores what is stored. The automatic loop needs CRON_SECRET set in Vercel (then redeploy);
            until then jobs can go out of date.
          </p>
        </div>
      )}

      <main className="relative mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-10">
        <div className="mb-6 empty:hidden">
          <ParkedPanel onApplied={() => void fetchMatches()} />
        </div>
        <AnimatePresence mode="wait">
          {loading && (
            <BootTrace
              key={'boot-' + primaryTab}
              tab={primaryTab}
              turn={bootTurn}
              done={!fetching}
              onFinish={endLoad}
            />
          )}
          {!loading && primaryTab === 'DISCOVERY' && (
            <motion.section
              key="DISCOVERY"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
              className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-8"
            >
              <aside className={SIDEBAR}>
                <RouteSwitch value={route} onChange={setRoute} counts={piles(discovery)} />
                <HudPanel label="LANES" status={available.length + ' NEW'} bodyClassName="p-0">
                  <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-1">
                    {SECTIONS.filter((s) => s.key !== 'ai' || hasAi).map((s) => {
                      const active = activeTab === s.key;
                      return (
                        <button
                          key={s.key}
                          onClick={() => setActiveTab(s.key)}
                          aria-pressed={active}
                          className={
                            'relative flex flex-col gap-0.5 border-phosphor/10 px-4 py-4 text-left transition-colors max-lg:border-r max-lg:last:border-r-0 max-sm:px-2.5 max-sm:even:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b lg:flex-row lg:items-center lg:justify-between lg:border-b lg:last:border-b-0 ' +
                            (active ? 'bg-phosphor/[0.08]' : 'hover:bg-phosphor/[0.03]')
                          }
                        >
                          {active && (
                            <span className="absolute inset-y-0 left-0 hidden w-0.5 bg-phosphor shadow-[0_0_10px_var(--color-phosphor)] lg:block" />
                          )}
                          <span>
                            <span
                              className={
                                'block font-mono text-[11px] font-bold tracking-[0.25em] max-sm:tracking-[0.04em]! ' +
                                (active ? 'text-phosphor' : 'text-ink/80')
                              }
                            >
                              {s.label}
                            </span>
                            <span className="hidden text-[11px] text-dim lg:block">{s.hint}</span>
                          </span>
                          <span
                            className={
                              'font-mono text-2xl font-extrabold ' + (active ? 'text-phosphor' : 'text-white/80')
                            }
                          >
                            {laneOf(s.key).length}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </HudPanel>

                {Object.values(hiddenBy).some((n) => n > 0) && (
                  <details className="border border-phosphor/15 bg-black/70" data-testid="hidden-by-filters">
                    <summary className="cursor-pointer px-4 py-3 font-mono text-[11px] font-bold tracking-[0.25em] text-ink/80 hover:text-phosphor">
                      HIDDEN BY FILTERS · {Object.values(hiddenBy).reduce((a, n) => a + n, 0)}
                    </summary>
                    <ul className="border-t border-phosphor/10 px-4 py-3 font-mono text-[11px] text-dim">
                      {Object.entries(hiddenBy)
                        .filter(([, n]) => n > 0)
                        .sort((a, b) => b[1] - a[1])
                        .map(([k, n]) => (
                          <li key={k} className="flex justify-between py-0.5">
                            <span>{HIDDEN_LABELS[k] ?? k}</span>
                            <span className="text-white/80">{n}</span>
                          </li>
                        ))}
                    </ul>
                    <p className="px-4 pb-3 text-[11px] text-dim">Counted on the pages loaded so far.</p>
                  </details>
                )}

                {inLane.length > 0 && (
                  <FilterRail
                    list={inLane}
                    filters={discoveryFilters}
                    onChange={setDiscoveryFilters}
                    label="FILTER://DISCOVERY"
                  />
                )}

                <HudPanel
                  label="FILTER://LOCATION"
                  status={placeLabel}
                  tone={place === 'global' ? 'info' : 'ok'}
                  bodyClassName="p-5"
                >
                  {seniority.years !== null && (
                    <p
                      className="mb-3 font-mono text-[10px] tracking-[0.2em] text-dim"
                      title="Set in Preferences: roles asking clearly more years than yours are hidden in every tab"
                    >
                      <span className="border border-phosphor/40 px-1.5 py-0.5 text-phosphor">
                        FITS {seniority.years} YR
                      </span>{' '}
                      {seniority.hidden ? `${seniority.hidden} senior roles hidden` : 'no senior roles hidden'}
                      {seniority.applied > 0 && (
                        <span title="Roles you applied to already (here, on another site per Gmail, or rejected since): never shown or sent twice">
                          {' · '}
                          {seniority.applied} already applied
                        </span>
                      )}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Where to look">
                    {(
                      [
                        ['global', 'ANYWHERE'],
                        ['remote', 'REMOTE'],
                        ...(myCities.length ? [['mine', 'MY CITIES']] : []),
                      ] as [Place, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={place === key}
                        onClick={() => setPlace(key)}
                        className={
                          'border px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-[0.2em] transition-colors ' +
                          (place === key
                            ? 'border-phosphor bg-phosphor text-black'
                            : 'border-phosphor/20 text-dim hover:border-phosphor/50 hover:text-phosphor')
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {yourCities.length > 0 && (
                    <>
                      <p className="mb-2 mt-4 font-mono text-[10px] tracking-[0.25em] text-dim">YOUR CITIES</p>
                      <div className="flex flex-wrap gap-1.5">
                        {yourCities.map(([city, count]) => {
                          const key: Place = `city:${city}`;
                          return (
                            <button
                              key={city}
                              type="button"
                              aria-pressed={place === key}
                              onClick={() => setPlace(place === key ? 'global' : key)}
                              className={
                                'border px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-[0.2em] transition-colors ' +
                                (place === key
                                  ? 'border-phosphor bg-phosphor text-black'
                                  : count
                                    ? 'border-phosphor/20 text-dim hover:border-phosphor/50 hover:text-phosphor'
                                    : 'border-hud-amber/30 text-hud-amber/70 hover:border-hud-amber')
                              }
                            >
                              {city.toUpperCase()} <span className="opacity-60">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                      {emptyCity && (
                        <p className="mt-2 text-[11px] leading-relaxed text-hud-amber">
                          No open jobs here yet. RADAR&apos;s company feeds rarely list smaller cities; local employers
                          come through Jooble, which needs its free API key (see the README).
                        </p>
                      )}
                    </>
                  )}
                  {topCities.length > 0 && (
                    <>
                      <p className="mb-2 mt-4 font-mono text-[10px] tracking-[0.25em] text-dim">
                        WHERE YOUR MATCHES ARE
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {topCities.map(([city, count]) => {
                          const key: Place = `city:${city}`;
                          return (
                            <button
                              key={city}
                              type="button"
                              aria-pressed={place === key}
                              onClick={() => setPlace(place === key ? 'global' : key)}
                              className={
                                'border px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-[0.2em] transition-colors ' +
                                (place === key
                                  ? 'border-phosphor bg-phosphor text-black'
                                  : 'border-phosphor/20 text-dim hover:border-phosphor/50 hover:text-phosphor')
                              }
                            >
                              {city.toUpperCase()} <span className="opacity-60">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <p className="mt-3 font-mono text-[10px] leading-relaxed tracking-[0.15em] text-dim">
                    {place === 'mine' ? myCities.join(' · ').toUpperCase() : 'SCORES USE YOUR PREFERENCE CITIES'}
                    {hiddenByLocation > 0 ? ' · ' + hiddenByLocation + ' HIDDEN' : ''}
                  </p>
                </HudPanel>

                <HudPanel
                  label="SIGNAL://QUALITY"
                  tone="info"
                  status="ALL LANES"
                  className={AFTER_LIST}
                  bodyClassName="space-y-3 p-5"
                >
                  {quality.map((q) => (
                    <div key={q.label} className="font-mono">
                      <div className="flex justify-between text-[10px] tracking-[0.25em]">
                        <span className="text-dim">
                          {q.label} <span className="text-dim/60">{q.hint}</span>
                        </span>
                        <span className="text-ink">{q.count}</span>
                      </div>
                      <div className="mt-1.5 h-1 bg-phosphor/10">
                        <div
                          className={'h-full ' + q.bar}
                          style={{ width: (available.length ? (q.count / available.length) * 100 : 0) + '%' }}
                        />
                      </div>
                    </div>
                  ))}
                </HudPanel>

                {heldList.length > 0 && (
                  <HudPanel
                    label="CAP://PER COMPANY"
                    status={PER_COMPANY + ' MAX'}
                    tone="info"
                    className={AFTER_LIST}
                    bodyClassName="p-5"
                  >
                    <p className="text-sm leading-relaxed text-dim">
                      One employer never floods this list: each shows its best {PER_COMPANY} roles, one fewer per
                      application you sent there, none after {PER_COMPANY}. Pick a company to see all its roles.
                    </p>
                    <ul className="mt-3 font-mono text-[11px]">
                      {heldList.slice(0, 8).map(([company, count]) => {
                        const sent = appliedPerCompany.get(company) || 0;
                        return (
                          <li key={company}>
                            <button
                              type="button"
                              onClick={() => showCompany(company)}
                              title="List every role from this company"
                              className="group flex min-h-6 w-full items-center justify-between gap-3 text-left"
                            >
                              <span className="truncate capitalize text-ink/85 transition-colors group-hover:text-phosphor">
                                {company}
                              </span>
                              <span
                                className={
                                  'shrink-0 tabular-nums ' + (sent >= PER_COMPANY ? 'text-hud-amber' : 'text-dim')
                                }
                              >
                                {sent >= PER_COMPANY ? `APPLIED ×${sent}` : `+${count} HELD`}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </HudPanel>
                )}

                <div className="hidden lg:block">{tunePanel}</div>
              </aside>

              <div className="min-w-0">
                <PageTitle kicker="// DISCOVERY" title="Live signals">
                  New matches from the latest scan{' '}
                  {activeTab === 'all'
                    ? 'across every lane'
                    : `in the ${SECTIONS.find((s) => s.key === activeTab)?.label} lane`}
                  , strongest first.
                </PageTitle>
                {focused ? (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-phosphor/30 bg-phosphor/[0.04] px-4 py-3 font-mono text-[11px] tracking-[0.2em]">
                    <span className="text-phosphor">
                      EVERY ROLE FROM {focusList[0].job.company.name.toUpperCase()} · {focusList.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFocus(null)}
                      className="text-dim transition-colors hover:text-phosphor"
                    >
                      BACK TO ALL SIGNALS
                    </button>
                  </div>
                ) : (
                  !loading &&
                  inLane.length > 0 && (
                    <QueryBar
                      filters={discoveryFilters}
                      scope="discovery"
                      shown={discoveryShown.length}
                      total={inLane.length}
                      onChange={setDiscoveryFilters}
                      aiSort={hasAi}
                    />
                  )
                )}
                {loading ? (
                  <div className="space-y-3" aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-40 animate-pulse border border-phosphor/10 bg-phosphor/[0.03]" />
                    ))}
                  </div>
                ) : !focused && inLane.length === 0 ? (
                  <EmptyState
                    label={'SIGNAL://' + activeTab.toUpperCase()}
                    title="No active signals."
                    body={scanNote || 'Nothing new in this lane. Scan to match your profile against live jobs.'}
                  >
                    {hasMore && <ShowMore left={0} onMore={() => {}} more={loadMore} busy={loadingMore} />}
                    <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                      {scanButton}
                      <Link
                        href="/settings"
                        className="border border-phosphor/30 px-4 py-2 font-mono text-[11px] tracking-[0.2em] text-phosphor/80 hover:text-phosphor"
                      >
                        TUNE PROFILE
                      </Link>
                    </div>
                  </EmptyState>
                ) : discoveryShown.length === 0 ? (
                  <EmptyState
                    label="SIGNAL://FILTERED"
                    title="No signals match your filters."
                    body="Drop a filter in the bar above, or clear them all."
                  >
                    <div className="mt-8 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setDiscoveryFilters(DEFAULT_FILTERS)}
                        className="border border-phosphor/40 px-4 py-2 font-mono text-[11px] font-bold tracking-[0.2em] text-phosphor hover:bg-phosphor/10"
                      >
                        RESET FILTERS
                      </button>
                    </div>
                    {hasMore && <ShowMore left={0} onMore={() => {}} more={loadMore} busy={loadingMore} />}
                  </EmptyState>
                ) : (
                  <div className="space-y-4">
                    {top.length > 0 && (
                      <div className="space-y-4 border-l-2 border-phosphor/60 pl-3 sm:pl-4">
                        <p className="font-mono text-[10px] tracking-[0.3em] text-phosphor">
                          TOP {top.length} · STRONGEST MATCHES
                        </p>
                        <AnimatePresence>{top.map(discoveryCard)}</AnimatePresence>
                      </div>
                    )}
                    {top.length > 0 && rest.length > 0 && (
                      <p className="pt-2 font-mono text-[10px] tracking-[0.3em] text-dim">
                        ALL OTHER MATCHES, BEST FIRST
                      </p>
                    )}
                    <AnimatePresence>{rest.map(discoveryCard)}</AnimatePresence>
                    <ShowMore
                      left={discoveryShown.length - pageSize}
                      onMore={() => setPageSize((n) => n + PAGE)}
                      more={hasMore ? loadMore : undefined}
                      busy={loadingMore}
                    />
                  </div>
                )}
              </div>
            </motion.section>
          )}

          {!loading && primaryTab === 'VAULT' && (
            <motion.section
              key="VAULT"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
              className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-8"
            >
              <aside className={'min-w-0 ' + SIDEBAR}>
                <RouteSwitch value={route} onChange={setRoute} counts={piles(filteredSaved)} />
                <HudPanel label="LANES" status={saved.length + ' SAVED'} bodyClassName="p-0">
                  <div className="grid grid-cols-3 lg:grid-cols-1">
                    {LANES.map((lane) => {
                      const active = vaultFilters.lane === lane.key;
                      const count = laneCounts[lane.key] ?? 0;
                      return (
                        <button
                          key={lane.key}
                          type="button"
                          onClick={() => setVaultFilters({ ...vaultFilters, lane: lane.key })}
                          aria-pressed={active}
                          className={
                            'relative flex flex-col gap-0.5 border-phosphor/10 px-4 py-3.5 text-left transition-colors max-lg:border-r max-lg:last:border-r-0 max-sm:px-2.5 lg:flex-row lg:items-center lg:justify-between lg:border-b lg:last:border-b-0 ' +
                            (active ? 'bg-phosphor/[0.08]' : 'hover:bg-phosphor/[0.03]')
                          }
                        >
                          {active && (
                            <span className="absolute inset-y-0 left-0 hidden w-0.5 bg-phosphor shadow-[0_0_10px_var(--color-phosphor)] lg:block" />
                          )}
                          <span>
                            <span
                              className={
                                'block font-mono text-[11px] font-bold tracking-[0.25em] max-sm:tracking-[0.04em]! ' +
                                (active ? 'text-phosphor' : 'text-ink/80')
                              }
                            >
                              {lane.label}
                            </span>
                            <span className="hidden text-[11px] text-dim lg:block">{lane.hint}</span>
                          </span>
                          <span
                            className={
                              'font-mono text-xl font-extrabold ' + (active ? 'text-phosphor' : 'text-white/80')
                            }
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </HudPanel>

                {saved.length > 0 && (
                  <FilterRail
                    list={saved}
                    stated={vaultExp}
                    filters={vaultFilters}
                    onChange={setVaultFilters}
                    label="FILTER://VAULT"
                  />
                )}

                <HudPanel
                  label="VAULT://STATUS"
                  status={autoVault ? 'AUTO' : 'MANUAL'}
                  className={AFTER_LIST}
                  bodyClassName="p-5"
                >
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-5 font-mono">
                    {vaultStats.map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-[10px] tracking-[0.25em] text-dim">{k}</dt>
                        <dd className="mt-1 text-2xl font-extrabold text-phosphor">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <Link
                    href="/settings#auto-vault"
                    className="mt-5 block border-t border-phosphor/10 pt-4 font-mono text-[11px] tracking-[0.2em] text-phosphor/70 transition-colors hover:text-phosphor"
                  >
                    {autoVault ? 'AUTO-SAVE ≥ ' + minScore + '%' : 'AUTO-VAULT OFF'} · CHANGE →
                  </Link>
                </HudPanel>
                {today.length > 1 && (
                  <div className={AFTER_LIST}>
                    <TodayPanel
                      today={today}
                      onOpen={setBriefingId}
                      onInfiltrate={() => startRun(today.map((m) => m.id))}
                    />
                  </div>
                )}
                <div className="hidden lg:block">{tunePanel}</div>
              </aside>

              <div className="min-w-0">
                <PageTitle
                  title="Your shortlist"
                  action={
                    savedShown.length > 1 && (
                      <button
                        type="button"
                        onClick={() => startRun(savedShown.map((m) => m.id))}
                        className="group/run flex w-full shrink-0 items-center justify-center gap-3 rounded-full border border-phosphor bg-phosphor/10 py-3.5 font-mono text-xs font-bold tracking-[0.35em] text-phosphor shadow-[0_0_28px_rgb(var(--glow)/0.3)] transition-all hover:bg-phosphor hover:text-black sm:w-auto sm:px-10"
                      >
                        <span className="h-2 w-2 animate-pulse rounded-full bg-phosphor group-hover/run:bg-black" />
                        <span className="glitch" data-text={'INFILTRATE ALL · ' + savedShown.length}>
                          INFILTRATE ALL · {savedShown.length}
                        </span>
                      </button>
                    )
                  }
                >
                  {autoVault
                    ? `Matches scoring ${minScore}%+ land here automatically. Change the bar in Preferences and this list follows at once.`
                    : 'Auto-vault is off. Save jobs from Discovery to keep them here.'}
                </PageTitle>

                {saved.length > 0 && (
                  <QueryBar
                    filters={vaultFilters}
                    scope="vault"
                    shown={savedShown.length}
                    total={saved.length}
                    onChange={setVaultFilters}
                    aiSort={hasAi}
                  />
                )}

                {saved.length === 0 ? (
                  <EmptyState
                    label="VAULT://EMPTY"
                    title="The Vault is empty."
                    body="Strong matches are saved automatically after each scan, or save jobs from Discovery yourself."
                  />
                ) : savedShown.length === 0 ? (
                  <EmptyState
                    label="VAULT://NO_MATCHES"
                    title="No jobs match your active filters."
                    body="Try clearing some filters or switching lanes to see more shortlisted postings."
                  >
                    <div className="mt-8 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setVaultFilters(DEFAULT_FILTERS)}
                        className="border border-phosphor/40 px-4 py-2 font-mono text-[11px] font-bold tracking-[0.2em] text-phosphor hover:bg-phosphor/10"
                      >
                        RESET FILTERS
                      </button>
                    </div>
                  </EmptyState>
                ) : (
                  <div className="space-y-4">
                    <AnimatePresence>
                      {savedShown.slice(0, pageSize).map((m) => (
                        <VaultCard
                          key={m.id}
                          match={m}
                          statedExp={vaultExp[m.job.id]?.text}
                          onAction={onAction}
                          onInfiltrate={(id) => startRun([id])}
                          onOpen={setBriefingId}
                          onHack={extension ? hackNow : undefined}
                          hackNote={hackNotes[m.id]}
                        />
                      ))}
                    </AnimatePresence>
                    <ShowMore left={savedShown.length - pageSize} onMore={() => setPageSize((n) => n + PAGE)} />
                  </div>
                )}
              </div>
            </motion.section>
          )}

          {!loading && primaryTab === 'OVERCLOCK' && (
            <motion.section
              key="OVERCLOCK"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
              className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] xl:gap-8"
            >
              <aside className={SIDEBAR}>
                <RouteSwitch value={route} onChange={setRoute} counts={piles(candidates)} />
                <HudPanel
                  label="OVERCLOCK://PROTOCOL"
                  status={
                    engine === null ? 'NO AI KEY' : engine ? 'ENGINE · ' + engine.name.toUpperCase() : 'HONEST MODE'
                  }
                  tone={engine === null ? 'alert' : 'warn'}
                  // Without an AI key it explains why OVERCLOCK is off, so it stays above the list.
                  className={engine === null ? '' : AFTER_LIST}
                  bodyClassName="space-y-3 p-5"
                >
                  {engine === null && (
                    <p className="font-mono text-xs leading-relaxed text-hud-red">
                      OVERCLOCK needs an AI key. Add one in{' '}
                      <Link href="/settings#ai-keys" className="underline underline-offset-4 hover:text-white">
                        Settings
                      </Link>{' '}
                      (Groq and Google Gemini have free ones), or set GEMINI_API_KEY on the server.
                    </p>
                  )}
                  {engine && <p className="font-mono text-[10px] tracking-[0.2em] text-dim">MODEL · {engine.model}</p>}
                  <p className="text-sm leading-relaxed text-dim">
                    The AI rewrites your resume for one job using only what is already in it: it reorders, sharpens, and
                    mirrors the posting’s wording where that is true.
                  </p>
                  <p className="text-sm leading-relaxed text-dim">
                    Nothing is invented. What the job wants and your resume cannot show is listed as a gap instead.
                  </p>
                  <p className="text-sm leading-relaxed text-dim">
                    The projection is measured with RADAR’s own matcher. When it clears your Vault bar, the job moves to
                    the Vault with the tailored resume attached.
                  </p>
                </HudPanel>
                <HudPanel
                  label="GAP://RADAR"
                  status={gapRadar.length + ' SKILLS'}
                  tone="info"
                  className={AFTER_LIST}
                  bodyClassName="p-5"
                >
                  {gapRadar.length === 0 ? (
                    <p className="text-sm text-dim">No repeated gaps across your near-misses.</p>
                  ) : (
                    <>
                      <ul className="space-y-2 font-mono text-xs">
                        {gapRadar.map(([skill, count]) => (
                          <li key={skill} className="flex items-center justify-between gap-3">
                            <span className="uppercase tracking-[0.15em] text-hud-amber">{skill}</span>
                            <span className="text-dim">
                              {count} job{count > 1 ? 's' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-4 text-xs leading-relaxed text-dim">
                        Have one of these for real? Add it in Preferences and every job that asks for it scores higher.
                      </p>
                    </>
                  )}
                </HudPanel>
              </aside>

              <div className="min-w-0">
                <PageTitle kicker="// OVERCLOCK" title={'Push near-misses past ' + bar}>
                  Jobs scoring {OVERCLOCK_MIN}–{bar - 1}%. Tailor your resume to one, then INFILTRATE it from the Vault.
                </PageTitle>
                {!overclockReady && (
                  <div className="mb-6">
                    <HudPanel label="OVERCLOCK://OFFLINE" status="MIGRATION NEEDED" tone="warn" bodyClassName="p-5">
                      <p className="text-sm text-dim">
                        Run <span className="font-mono text-phosphor">005_sources_ops_overclock.sql</span> in the
                        Supabase SQL editor to switch OVERCLOCK on.
                      </p>
                    </HudPanel>
                  </div>
                )}
                {candidatesShown.length === 0 ? (
                  <EmptyState
                    label="OVERCLOCK://IDLE"
                    title="No near-misses right now."
                    body={`Jobs scoring ${OVERCLOCK_MIN}–${bar - 1}% show up here after a scan. Strong matches are already in your Vault.`}
                  >
                    {hasMore && <ShowMore left={0} onMore={() => {}} more={loadMore} busy={loadingMore} />}
                  </EmptyState>
                ) : (
                  <div className="space-y-4">
                    <AnimatePresence>
                      {candidatesShown.slice(0, pageSize).map((m) => (
                        <OverclockCard
                          key={m.id}
                          match={m}
                          tailored={tailoredByJob[m.job.id]}
                          busy={tailoring.includes(m.id)}
                          onTailor={(id, force) => void tailor(id, force)}
                          onReview={setPreview}
                          onOpen={setBriefingId}
                          onHack={extension ? (id) => void tailorAndHack(id) : undefined}
                          hackNote={hackNotes[m.id]}
                        />
                      ))}
                    </AnimatePresence>
                    <ShowMore
                      left={candidatesShown.length - pageSize}
                      onMore={() => setPageSize((n) => n + PAGE)}
                      more={hasMore ? loadMore : undefined}
                      busy={loadingMore}
                    />
                  </div>
                )}
                <ResumeArchive
                  items={Object.values(tailoredByJob)}
                  sent={applied.map((m) => m.resume_version_id)}
                  onReview={setPreview}
                />
              </div>
            </motion.section>
          )}

          {!loading && primaryTab === 'UPSKILL' && (
            <motion.section
              key="UPSKILL"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
            >
              <PageTitle kicker="// LEVEL UP" title="Close the gaps, get found">
                The skills your matches ask for most and your resume does not show yet, as a plan with a proof project
                for each. Then a LinkedIn profile written for the roles you target, so recruiters come to you.
              </PageTitle>
              <div className="space-y-6">
                <HudPanel label="SKILL://GAPS" status="FROM YOUR MATCHES" tone="info">
                  <UpskillPanel />
                </HudPanel>
                <HudPanel label="INBOUND://LINKEDIN" status="RECRUITERS SEARCH HERE" tone="info">
                  <LinkedInPanel />
                </HudPanel>
              </div>
            </motion.section>
          )}

          {!loading && primaryTab === 'OPS' && (
            <motion.section
              key="OPS"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16, transition: { duration: 0.15 } }}
            >
              <PageTitle kicker="// C2 · OPS" title="Command & control">
                Every application, where it stands, and what RADAR has noticed since you applied.
              </PageTitle>
              <AddApplied
                api={api}
                onAdded={(text) => (setNotice({ tone: 'ok', text }), tellOtherTabs(), void fetchMatches())}
              />
              <DismissedList api={api} onRestored={() => (tellOtherTabs(), void fetchMatches())} />

              {!opsReady && (
                <div className="mb-6">
                  <HudPanel label="OPS://OFFLINE" status="MIGRATION NEEDED" tone="warn" bodyClassName="p-5">
                    <p className="text-sm text-dim">
                      Stages and notes switch on after running{' '}
                      <span className="font-mono text-phosphor">supabase/migrations/005_sources_ops_overclock.sql</span>{' '}
                      in the Supabase SQL editor. Your applications are listed below meanwhile.
                    </p>
                  </HudPanel>
                </div>
              )}

              {applied.length > 0 && <OpsLedger applied={applied} />}

              {applied.length === 0 ? (
                <EmptyState
                  label="OPS://QUIET"
                  title="No active operations."
                  body="Apply to a job from Discovery or the Vault and it will be tracked here, stage by stage."
                />
              ) : (
                <>
                  {(() => {
                    // Every word you type must appear in the company, role, place, stage or notes.
                    const words = opsQuery.toLowerCase().split(/\s+/).filter(Boolean);
                    const hit = (m: MatchedJob) => {
                      const hay = [m.job.company.name, m.job.title, m.job.location, m.stage, m.notes]
                        .join(' ')
                        .toLowerCase();
                      return words.every((w) => hay.includes(w));
                    };
                    const lanes: [OpsLane, string, MatchedJob[]][] = (
                      [
                        ...ACTIVE_STAGES.map((s): [OpsLane, string, MatchedJob[]] => [
                          s,
                          STAGE_META[s].label,
                          applied.filter((m) => (m.stage || 'applied') === s),
                        ]),
                        ['closed', 'CLOSED', archived],
                        ['attention', 'NEED ATTENTION', activeOps.filter((m) => opsSignals(m).length > 0)],
                      ] as [OpsLane, string, MatchedJob[]][]
                    ).map(([k, label, items]) => [k, label, items.filter(hit)]);
                    const [, openLabel, list] = lanes.find(([k]) => k === opsLane) ?? lanes[0];
                    const color = LANE_COLOR[opsLane];
                    return (
                      <>
                        <label className="mb-3 flex items-center gap-2 border border-phosphor/25 bg-black/60 px-3 py-2 focus-within:border-phosphor">
                          <span className="font-mono text-[10px] font-bold tracking-[0.2em] text-phosphor">
                            SEARCH://
                          </span>
                          <input
                            type="search"
                            value={opsQuery}
                            onChange={(e) => setOpsQuery(e.target.value)}
                            placeholder="company, role, city, stage, note…"
                            aria-label="Search your applications"
                            className="min-w-0 flex-1 bg-transparent font-mono text-sm text-white outline-none placeholder:text-dim/60"
                          />
                          {opsQuery && (
                            <span className="font-mono text-[10px] text-dim">
                              {lanes.reduce((n, [k, , items]) => n + (k === 'attention' ? 0 : items.length), 0)} found
                            </span>
                          )}
                        </label>
                        <div
                          className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
                          role="tablist"
                          aria-label="Applications by stage"
                        >
                          {lanes.map(([k, label, items]) => {
                            const on = k === opsLane;
                            const c = LANE_COLOR[k];
                            return (
                              <motion.button
                                key={k}
                                type="button"
                                role="tab"
                                aria-selected={on}
                                onClick={() => setOpsLane(k)}
                                whileTap={{ scale: 0.96 }}
                                className="group relative overflow-hidden border bg-black/60 p-4 text-left transition-colors"
                                style={{
                                  borderColor: on ? c : c + '33',
                                  boxShadow: on ? `0 0 0 1px ${c}, 0 0 28px ${c}40, inset 0 0 24px ${c}14` : 'none',
                                }}
                              >
                                {on && (
                                  <motion.span
                                    layoutId="ops-lane"
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: `linear-gradient(135deg, ${c}22, transparent 70%)` }}
                                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                                  />
                                )}
                                <span className="relative flex items-center justify-between">
                                  <motion.span
                                    key={on ? 'on' : 'off'}
                                    initial={on ? { rotateX: -90, opacity: 0 } : false}
                                    animate={{ rotateX: 0, opacity: 1 }}
                                    transition={{ duration: 0.35 }}
                                    className="font-mono text-2xl font-extrabold"
                                    style={{ color: on ? c : 'var(--color-white)' }}
                                  >
                                    {items.length}
                                  </motion.span>
                                  <motion.span
                                    aria-hidden="true"
                                    animate={{ rotate: on ? 360 : 0 }}
                                    transition={{ duration: 0.6, ease: 'easeInOut' }}
                                    className="font-mono text-sm"
                                    style={{ color: c }}
                                  >
                                    ◈
                                  </motion.span>
                                </span>
                                <span
                                  className={
                                    'relative mt-1 block font-mono text-[10px] tracking-[0.25em] ' +
                                    (on ? '' : 'text-dim group-hover:text-white')
                                  }
                                  style={on ? { color: c } : undefined}
                                >
                                  {label}
                                </span>
                              </motion.button>
                            );
                          })}
                        </div>

                        <AnimatePresence mode="wait">
                          <motion.section
                            key={opsLane}
                            aria-label={openLabel}
                            initial={{ clipPath: 'inset(0 0 100% 0)', opacity: 0.4 }}
                            animate={{ clipPath: 'inset(0 0 0% 0)', opacity: 1 }}
                            exit={{ clipPath: 'inset(0 0 100% 0)', opacity: 0 }}
                            transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                            className="relative border bg-black/40 p-4 sm:p-5"
                            style={{ borderColor: color + '55', boxShadow: `inset 0 1px 0 ${color}` }}
                          >
                            <div
                              className="mb-4 flex items-center justify-between gap-3 border-b pb-3"
                              style={{ borderColor: color + '33' }}
                            >
                              <p className="font-mono text-[11px] font-bold tracking-[0.3em]" style={{ color }}>
                                {'// ' + openLabel}
                                <span className="ml-2 text-dim">
                                  {list.length}{' '}
                                  {opsLane === 'applied' ? 'OPERATIONS IN FLIGHT' : list.length === 1 ? 'JOB' : 'JOBS'}
                                </span>
                              </p>
                              <span
                                className="h-2 w-2 shrink-0 animate-pulse rounded-full"
                                style={{ background: color, boxShadow: `0 0 10px ${color}` }}
                              />
                            </div>
                            {opsLane === 'attention' && (
                              <p className="-mt-2 mb-4 font-mono text-[10px] leading-relaxed tracking-[0.12em] text-dim">
                                Open applications from every stage that want a move: no word for a week (follow up),
                                none for two weeks (likely ghosted), or a posting that closed. Each card stays in its
                                own stage too.
                              </p>
                            )}
                            {list.length ? (
                              <div
                                className={
                                  'grid items-start gap-3 sm:grid-cols-2 ' +
                                  (opsLane === 'applied' ? 'lg:grid-cols-3 2xl:grid-cols-4' : 'xl:grid-cols-3')
                                }
                              >
                                {list.map((m, i) => (
                                  <motion.div
                                    key={m.id}
                                    initial={{ opacity: 0, y: -10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: Math.min(i, 12) * 0.035 }}
                                    className="min-w-0"
                                    style={
                                      opsLane === 'applied'
                                        ? { borderLeft: `2px solid ${color}`, paddingLeft: 6 }
                                        : undefined
                                    }
                                  >
                                    <OpsCard
                                      match={m}
                                      loadSent={(id) => loadSent(api, id)}
                                      editable={opsReady}
                                      onStage={setStage}
                                      onNotes={setNotes}
                                      onAction={onAction}
                                      onOpen={setBriefingId}
                                    />
                                  </motion.div>
                                ))}
                              </div>
                            ) : (
                              <p className="py-10 text-center font-mono text-[11px] tracking-[0.25em] text-dim/70">
                                {opsLane === 'attention'
                                  ? 'NOTHING NEEDS YOU · ALL QUIET'
                                  : 'NO ' + openLabel + ' YET · MOVE A CARD HERE FROM ITS STAGE MENU'}
                              </p>
                            )}
                          </motion.section>
                        </AnimatePresence>
                      </>
                    );
                  })()}
                </>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <Modal
        open={!!runMatch}
        onClose={() => setRun(null)}
        label={'INFILTRATE://' + (runMatch?.job.company.name.toUpperCase() ?? '')}
        status={
          run && run.ids.length > 1 ? (
            <span className="text-hud-amber">
              {run.i + 1}/{run.ids.length}
            </span>
          ) : undefined
        }
        wide
      >
        {runMatch && run && (
          <RunPanel
            key={runMatch.id}
            match={runMatch}
            position={run.i + 1}
            total={run.ids.length}
            tailored={tailoredByJob[runMatch.job.id]}
            tailoring={tailoring.includes(runMatch.id)}
            fullName={user?.fullName || ''}
            email={user?.primaryEmailAddress?.emailAddress || ''}
            onTailor={(id) => void tailor(id)}
            onReview={setPreview}
            onApplied={onApplied}
            onSkip={nextRun}
          />
        )}
      </Modal>
      <Modal open={!!preview} onClose={() => setPreview(null)} label="OVERCLOCK://REVIEW" wide>
        {preview && <TailorPreview key={preview} id={preview} />}
      </Modal>

      {scanRun > 0 && (
        <ScanConsole key={scanRun} onFinished={onScanFinished} onFailed={onScanFailed} onClose={closeScan} />
      )}

      <JobTerminal
        match={briefing}
        onClose={() => setBriefingId(null)}
        onAction={onAction}
        onInfiltrate={(id) => startRun([id])}
        onHack={extension ? hackNow : undefined}
      />

      <Toast notice={notice} onClose={closeNotice} />
    </div>
  );
}
