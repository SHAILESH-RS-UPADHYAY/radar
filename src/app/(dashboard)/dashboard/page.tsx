'use client';

import { AddApplied } from '@/components/dashboard/AddApplied';
import { DismissedList } from '@/components/dashboard/DismissedList';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserButton, useUser } from '@clerk/nextjs';
import { AnimatePresence, motion } from 'framer-motion';
import { useApi } from '@/lib/hooks/use-api';
import { BootTrace } from '@/components/dashboard/BootTrace';
import { jobKey } from '@/lib/scraper/utils';
import { loadSent } from '@/lib/apply/client';
import { PER_COMPANY, isOpenApplication, type MatchStatus, type Stage } from '@/types';

type OpsLane = Stage | 'closed' | 'attention';
/** Each lane's colour: APPLIED is cyan, the pipeline warms up towards OFFER. */
// A stage takes its colour from the look, so its count and title read on a light page too. Rejected and attention keep
// RADAR's own red and orange (--lane-red, --lane-alert in globals.css), which a look trades for its red and amber.
const LANE_COLOR: Record<OpsLane, string> = {
  applied: 'var(--color-hud-cyan)',
  screening: 'var(--color-hud-amber)',
  interview: 'var(--color-phosphor)',
  offer: 'var(--color-hud-violet)',
  rejected: 'var(--lane-red)',
  withdrawn: 'var(--color-dim)',
  closed: 'var(--lane-red)',
  attention: 'var(--lane-alert)',
};
/** A stage's colour at part strength, for its border, glow and wash. */
const wash = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
import '@/components/hud/head-keys.css';
import { RadarLogo } from '@/components/hud/RadarLogo';
import { NavIcon } from '@/components/hud/NavIcon';
import { UplinkEdge } from '@/components/outreach/UplinkEdge';
import {
  MoreSheet,
  passTurn,
  SectionBar,
  SectionDeck,
  useNavLooks,
  type NavItem,
} from '@/components/dashboard/SectionNav';
import { HudPanel, SignalTrace, StatusLight } from '@/components/hud/Hud';
import { RouteSwitch, type Route } from '@/components/dashboard/RouteSwitch';
import { applyLane, postingKey, postingKeys } from '@/lib/apply/lane';
import { Toast, type Notice } from '@/components/hud/Toast';
import { OpsCard } from '@/components/dashboard/OpsCard';
import { OpsLedger } from '@/components/dashboard/OpsLedger';
import { OpsSources, OutreachCard } from '@/components/dashboard/OpsSources';
import { ANY_SOURCE, cameFrom } from '@/lib/apply/origin';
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
import { SYNC_CHANNEL, tellOtherTabs, useHack } from '@/components/dashboard/use-hack';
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
// The loop runs every 3 hours: 12 hours without a run, or without one new job, is worth saying (was 48 until 2026-12-24).
const STALE_MS = 12 * 3600_000;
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
      className="w-full border border-phosphor/30 py-3 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10 active:scale-[0.99] disabled:opacity-60"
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
      <p className="font-mono text-4xl text-phosphor-mid">[ ∅ ]</p>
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
      <div className="min-w-0 flex-1">
        {kicker && <p className="font-mono text-label tracking-label text-phosphor-mid">{kicker}</p>}
        <div className="mt-2 flex items-baseline gap-4">
          <h1 className="font-mono text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1>
          <SignalTrace />
        </div>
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
// instead of pushing it two screens down a phone. From lg it stays under the top bar and the band the navigation may
// have there, and clear of a band at the bottom (--nav-top and --nav-bottom, section-nav.css). nav-side: the
// navigation's honeycomb stands at the top of this column.
const SIDEBAR =
  'nav-side space-y-panel max-lg:contents max-lg:space-y-0 lg:sticky lg:top-[calc(4.5rem+var(--nav-top))] lg:max-h-[calc(100dvh-5.5rem-var(--nav-top)-var(--nav-bottom))] lg:-mx-px lg:overflow-y-auto lg:overscroll-contain lg:p-px';
/** A sidebar panel that reads after the list on phones and tablets. */
const AFTER_LIST = 'max-lg:order-1';

/** Preferences' gear spins from the click until the page opens (it waits on a server round trip). */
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
  const [opsFrom, setOpsFrom] = useState(ANY_SOURCE);
  const [hiddenBy, setHiddenBy] = useState<Record<string, number>>({});
  const [seniority, setSeniority] = useState<{ years: number | null; hidden: number; applied: number }>({
    years: null,
    hidden: 0,
    applied: 0,
  });
  const [vaultExp, setVaultExp] = useState<Record<string, StatedExperience>>({});
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('DISCOVERY');
  const [moreOpen, setMoreOpen] = useState(false);
  // The looks the navigation wears. Opening a section hands it to the next ones.
  const { deck, bar: phoneBar, turns, turned, turn } = useNavLooks();
  // GHOST MODE (RADAR applies by itself) or MANUAL OVERRIDE (Indeed, LinkedIn, Workday, sites): one switch for every list.
  const [route, setRoute] = useState<Route>('auto');
  // Long lists render in pages: thousands of animated cards at once froze the tab.
  const [pageSize, setPageSize] = useState(PAGE);
  // A tab opens at its top, not wherever the last tab was scrolled to.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [primaryTab]);
  const [activeTab, setActiveTab] = useState<LaneTab>('all');
  // A phone's sheets (under 768 px): NEEDS YOU, and Discovery's left column. Back and Escape close the open one.
  const [sheet, setSheet] = useState<'needs' | 'filters' | null>(null);
  const [parkedCount, setParkedCount] = useState(0);
  const closeSheet = useCallback(() => {
    if (window.history.state?.radarSheet) window.history.back();
    else setSheet(null);
  }, []);
  useEffect(() => {
    if (!sheet) return;
    window.history.pushState({ ...window.history.state, radarSheet: true }, '');
    const shut = () => setSheet(null);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && closeSheet();
    window.addEventListener('popstate', shut);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('popstate', shut);
      window.removeEventListener('keydown', key);
    };
  }, [sheet, closeSheet]);
  const sheetHead = (name: string) => (
    <div className="phone-sheet-head md:hidden">
      <span>{name}</span>
      <button type="button" autoFocus onClick={closeSheet}>
        DONE
      </button>
    </div>
  );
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
  /** The new matches of the last 24 hours at or above the Vault bar, by source, and when the newest of any score came. */
  const [fresh, setFresh] = useState<{
    bar: number;
    total: number;
    newest: string | null;
    /** No job of any score for 12 hours, as of the load. */
    quiet: boolean;
    sources: { name: string; day: number }[];
  } | null>(null);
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

  /** Your word over the rule that put a job abroad under MAYBE: to the main feed, or back. */
  const setLane = useCallback(
    async (id: string, lane: 'main' | 'maybe') => {
      const move = (to: 'main' | 'maybe') =>
        setMatches((prev) =>
          prev.map((m) => {
            const why = m.maybe || m.back;
            if (m.id !== id || !why) return m;
            return to === 'main' ? { ...m, maybe: null, back: why } : { ...m, maybe: why, back: undefined };
          }),
        );
      move(lane);
      try {
        const res = await save('/api/vault', { ids: [id], lane });
        if (!res.ok || !(await res.json()).updated) throw new Error('HTTP ' + res.status);
      } catch (err) {
        console.warn('[DASHBOARD] lane not saved, reverting:', err);
        move(lane === 'main' ? 'maybe' : 'main');
        setNotice({ tone: 'alert', text: 'Could not save that change, so it was reverted. Try again.' });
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
      const newest: string | null = data.fresh?.newest ?? null;
      setFresh(data.fresh ? { ...data.fresh, quiet: !!newest && Date.now() - Date.parse(newest) > STALE_MS } : null);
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
      turn();
      void showLoad(Date.now() - loadedAt.current > TAB_FRESH_MS);
    },
    [primaryTab, showLoad, turn],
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

  // First visit with an empty feed: scan once automatically. A list that did not load is not an empty one: a scan then
  // would spend the account's AI key and lie over RETRY.
  useEffect(() => {
    if (loading || !loadedAt.current || noProfile || autoScanned.current || matches.length > 0) return;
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
  // What a JD pushes down (no sponsorship, a language) goes to the bottom of MAYBE, in the order it had.
  const maybeList = shown
    .filter((m) => m.status === 'new' && !!m.maybe)
    .sort((a, b) => Number(!!a.maybe_low) - Number(!!b.maybe_low));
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
        onLane={setLane}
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

  // ↯ HACK (use-hack.ts): opens a job's form through the extension and hears what happens to it.
  const {
    extension,
    hack: hackNow,
    notes: hackNotes,
  } = useHack({
    find: (id) => loaded.find((m) => m.id === id),
    // The same posting (another lane, an alert that linked it differently), or the same role at the company.
    twin: (m, url) => {
      const key = postingKey(url);
      const role = jobKey(m.job.company.name, m.job.title);
      return applied.find(
        (a) =>
          a.id !== m.id &&
          ((key && postingKeys(a.job).includes(key)) || jobKey(a.job.company.name, a.job.title) === role),
      );
    },
    // ponytail: counts every application to the company, not the last 90 days (the list carries no applied date).
    sentTo: (company) => applied.filter((a) => a.job.company.name === company).length,
    setStatus,
    remove: (id) => setMatches((all) => all.filter((m) => m.id !== id)),
    reload: fetchMatches,
    notify: setNotice,
    current: runMatch?.id,
    next: nextRun,
  });

  // OVERCLOCK's one click: tailor the resume for this job when it has none yet, then HACK it. The prepared form picks
  // up the tailored resume (prepareForm returns its id), and the application records which version went out.
  const tailorAndHack = async (id: string) => {
    const m = loaded.find((x) => x.id === id);
    if (m && !tailoredByJob[m.job.id]) await tailor(id);
    await hackNow(id);
  };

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
  const rooms: Record<PrimaryTab, NavItem> = {
    DISCOVERY: {
      key: 'DISCOVERY',
      label: 'DISCOVERY',
      short: 'DISCOVER',
      icon: 'radar',
      count: available.length,
      waiting: true,
      hint: 'New matches from the latest scan.',
    },
    VAULT: {
      key: 'VAULT',
      label: 'THE VAULT',
      short: 'VAULT',
      icon: 'vault',
      count: saved.length,
      hint: 'Saved jobs you can apply to.',
    },
    OVERCLOCK: {
      key: 'OVERCLOCK',
      label: 'OVERCLOCK',
      short: 'BOOST',
      icon: 'bolt',
      count: candidates.length,
      hint: 'Near misses you can tailor your resume to.',
    },
    OPS: {
      key: 'OPS',
      label: 'C2 · OPS',
      short: 'OPS',
      icon: 'checks',
      count: activeOps.length,
      hint: 'Every application and where it stands.',
    },
    UPSKILL: {
      key: 'UPSKILL',
      label: 'LEVEL UP',
      short: 'LEVEL UP',
      icon: 'chevrons',
      count: null,
      word: 'PLAN',
      hint: 'A plan for the skills your matches ask for.',
    },
  };
  // Pages of their own. Recon (flag scout) only when it is on for you.
  const reconPage: NavItem | null = recon && {
    key: 'RECON',
    label: 'RECON',
    short: 'RECON',
    icon: 'binoculars',
    count: recon.waiting,
    waiting: true,
    href: '/recon',
    hint: 'Jobs your saved searches found, waiting for your yes or no.',
  };
  const zeroDayPage: NavItem = {
    key: 'ZERO-DAY',
    label: 'ZERO-DAY',
    short: 'ZERO-DAY',
    icon: 'crosshair',
    count: null,
    word: 'AUTO',
    href: '/zero-day',
    hint: "Fills today's job forms one after another.",
    tour: 'zeroday',
  };
  // On wide screens it stands at the right edge (UplinkEdge), so only a phone lists it.
  const uplinkPage: NavItem = {
    key: 'UPLINK',
    label: 'UPLINK',
    short: 'UPLINK',
    icon: 'send',
    count: null,
    href: '/outreach',
    hint: 'Every message, mail and application you sent, logged once.',
  };
  const { DISCOVERY, VAULT, OVERCLOCK, OPS, UPSKILL } = rooms;
  // Tablets and laptops show everything: the sections, then the pages.
  const deckNav = [DISCOVERY, VAULT, OVERCLOCK, OPS, UPSKILL, ...(reconPage ? [reconPage] : []), zeroDayPage];
  // A phone's bar has five slots. With Recon on, Recon takes one and LEVEL UP moves behind MORE.
  const barNav = reconPage
    ? [DISCOVERY, reconPage, VAULT, OVERCLOCK, OPS]
    : [DISCOVERY, VAULT, OVERCLOCK, OPS, UPSKILL];
  const moreNav: NavItem[] = [
    ...(reconPage ? [UPSKILL] : []),
    uplinkPage,
    zeroDayPage,
    {
      key: 'PREFERENCES',
      label: 'PREFERENCES',
      short: 'PREFS',
      icon: 'cog',
      count: null,
      href: '/settings',
      hint: 'Roles, cities, Gmail and your look.',
    },
  ];
  const openSection = (key: string) => openTab(key as PrimaryTab);
  const autoVault = vaultSettings?.auto_vault !== false;
  // The status readouts: one strip under the header from lg up. Below that they fold into one line, the link and the
  // last scan, and the line opens the rest as a list.
  const linkLight = <StatusLight tone={scanning ? 'warn' : 'ok'}>{scanning ? 'SCANNING' : 'LINK ACTIVE'}</StatusLight>;
  // The loop runs, yet nothing new has reached you for 12 hours. Someone with no match at all is not told so.
  const quiet = !!fresh?.quiet && !pipeline?.stale;
  /** `span` and `more` end the name and the value where there is room: the strip from 1280 px, and a phone's list. */
  const readouts: { label: string; span?: string; value: string; more?: string; warn?: boolean }[] = [
    { label: 'LAST SCAN', value: timeAgo(vaultSettings?.last_matched_at ?? null) ?? 'never' },
    { label: 'AUTO-VAULT', value: autoVault ? '≥ ' + minScore + '%' : 'OFF' },
    { label: 'SIGNALS', value: String(matches.length) },
    ...(fresh
      ? [
          {
            label: 'NEW',
            span: '24 H',
            value: String(fresh.total),
            // The bar and the largest source. The strip has room for them from 1280 px; a phone's list always has.
            more: [
              `AT ${fresh.bar}%+`,
              ...fresh.sources.slice(0, 1).map((s) => `${s.name.toUpperCase()} ${s.day}`),
            ].join(' · '),
            warn: quiet,
          },
        ]
      : []),
    ...(pipeline ? [{ label: 'JOBS REFRESHED', value: timeAgo(pipeline.at) ?? 'never', warn: pipeline.stale }] : []),
    ...(user?.firstName ? [{ label: 'OPERATOR', value: user.firstName.toUpperCase() }] : []),
  ];

  // The top bar's two keys are one pair (hud/head-keys.css, .k1): SCAN NOW with a small live scope, PREFERENCES with
  // a knob and a gold needle.
  const scanButton = (
    <button
      data-tour="scan"
      onClick={handleScan}
      disabled={scanning}
      aria-label={scanning ? 'Scanning' : 'Scan now'}
      className={'key k1 k1-scan' + (scanning ? ' busy' : '')}
    >
      <span className="scope" aria-hidden>
        <i className="beam" />
        <i className="beam fast" />
        <i className="blip" />
      </span>
      {/* A phone's header has room for one word: there the button reads SCAN in both states. */}
      <span className="lbl">
        SCAN<span className="max-sm:hidden">{scanning ? 'NING' : ' NOW'}</span>
      </span>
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
    <HudPanel label="TUNE://MATCHES" tone="idle" bodyClassName="px-inset py-5">
      <p className="text-sm leading-relaxed text-dim">
        Target roles and confirmed skills sharpen every score. Change them any time; the next scan uses them.
      </p>
      <Link
        href="/settings"
        className="mt-4 block border border-phosphor/40 py-2.5 text-center font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10"
      >
        OPEN PREFERENCES →
      </Link>
    </HudPanel>
  );

  return (
    <div
      data-deck={deck}
      data-bar={phoneBar}
      // The honeycomb takes the top of a section's left column, so it needs a section that has one.
      data-side={primaryTab === 'DISCOVERY' || primaryTab === 'VAULT' || primaryTab === 'OVERCLOCK' ? '' : undefined}
      className={'nav-root relative min-h-screen bg-void' + (turned ? ' nav-turn' : '')}
    >
      <Tour hold={loading || noProfile || scanRun > 0} />
      <div className="hud-grid pointer-events-none fixed inset-0" aria-hidden="true" />
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgb(var(--glow)/0.07),transparent_65%)]"
        aria-hidden="true"
      />

      <header className="sticky top-0 z-40 border-b border-phosphor/15 bg-black/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-10">
          <Link
            href="/"
            aria-label="RADAR home"
            className="flex h-11 shrink-0 items-center transition-opacity hover:opacity-85"
          >
            {/* Under 340 px the dial stands alone: the wordmark would push the account button off the bar. */}
            <RadarLogo word="max-[339px]:hidden" />
          </Link>

          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              data-tour="more"
              onClick={() => setMoreOpen(true)}
              aria-label="More"
              aria-haspopup="dialog"
              // Lit while the section in view is one of the sheet's: the bar has no slot to light for it. on-bar: only
              // where the navigation is the phone's bar (section-nav.css).
              className={
                'on-bar nv-host flex h-11 w-11 items-center justify-center border transition-colors hover:border-phosphor/60 hover:text-phosphor ' +
                (moreNav.some((item) => item.key === primaryTab)
                  ? 'border-phosphor/60 bg-phosphor/[0.07] text-phosphor'
                  : 'border-phosphor/20 text-dim')
              }
            >
              <NavIcon name="menu" />
            </button>
            {/* on-deck: where the navigation is the deck. A phone has PREFERENCES behind MORE. */}
            <Link data-tour="prefs" href="/settings" aria-label="Preferences" className="on-deck key k1 k1-pref">
              <span className="knob" aria-hidden />
              <span className="lbl">PREFERENCES</span>
              <i className="scale" aria-hidden>
                <b className="needle" />
              </i>
            </Link>
            {scanButton}
            <UserButton
              appearance={{ elements: { userButtonAvatarBox: 'h-8 w-8 rounded-none border border-phosphor/40' } }}
            />
          </div>
        </div>
      </header>

      <div className="relative border-b border-phosphor/10 bg-black/50 max-lg:hidden">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 font-mono text-label tracking-label text-dim sm:px-6 lg:px-10">
          {linkLight}
          {readouts.map((r) => (
            <span key={r.label} className={r.label === 'OPERATOR' ? 'ml-auto' : undefined}>
              {r.label}
              {r.span && <span className="max-xl:hidden"> {r.span}</span>}{' '}
              <span className={r.warn ? 'text-hud-amber' : 'text-phosphor-low'}>
                {r.value}
                {r.more && <span className="max-xl:hidden"> {r.more}</span>}
              </span>
            </span>
          ))}
        </div>
      </div>
      <details className="group relative border-b border-phosphor/10 bg-black/50 font-mono text-label tracking-label text-dim lg:hidden">
        <summary className="flex h-11 cursor-pointer list-none items-center gap-3 px-4 transition-colors focus-visible:-outline-offset-4 active:bg-phosphor/[0.06] sm:px-6 [&::-webkit-details-marker]:hidden">
          {linkLight}
          {/* Open, the list below says it again, so the line keeps only the link. */}
          <span className="ml-auto min-w-0 truncate group-open:invisible">
            <span className="max-[339px]:hidden">{readouts[0].label} </span>
            <span className="text-phosphor-low">{readouts[0].value}</span>
          </span>
          <NavIcon
            name="chevron"
            className="h-4 w-4 shrink-0 rotate-90 transition-transform group-open:-rotate-90 motion-reduce:transition-none"
          />
        </summary>
        <dl className="grid grid-cols-[auto_auto] justify-start gap-x-8 gap-y-2 px-4 pb-3.5 sm:px-6">
          {readouts.map((r) => (
            <Fragment key={r.label}>
              <dt>
                {r.label}
                {r.span && ' ' + r.span}
              </dt>
              <dd className={r.warn ? 'text-hud-amber' : 'text-phosphor-low'}>
                {r.value}
                {r.more && ' ' + r.more}
              </dd>
            </Fragment>
          ))}
        </dl>
      </details>

      {pipeline?.stale && (
        <div className="relative border-b border-hud-amber/30 bg-hud-amber/[0.06]">
          <p className="mx-auto max-w-[1440px] px-4 py-2.5 font-mono text-label leading-relaxed text-hud-amber sm:px-6 lg:px-10">
            ⚠ PIPELINE://STALE · jobs were {pipeline.at ? 'last refreshed ' + timeAgo(pipeline.at) : 'never refreshed'}.
            The automatic loop reads the job sources every 3 hours and has missed its turns. SCAN only re-scores what is
            stored, so jobs can go out of date until the loop runs again.
          </p>
        </div>
      )}
      {quiet && (
        <div className="relative border-b border-hud-amber/30 bg-hud-amber/[0.06]">
          <p className="mx-auto max-w-[1440px] px-4 py-2.5 font-mono text-label leading-relaxed text-hud-amber sm:px-6 lg:px-10">
            ⚠ PIPELINE://QUIET · the loop last ran {timeAgo(pipeline?.at ?? null) ?? 'a while ago'}, and your newest job
            came {timeAgo(fresh?.newest ?? null)}. The sources had nothing new for you, or one of them has stopped.
          </p>
        </div>
      )}

      <SectionDeck items={deckNav} active={primaryTab} onOpen={openSection} look={deck} />

      {/* The room under the list is the navigation's, when it has a bar or a band down there. */}
      <main className="relative mx-auto max-w-[1440px] px-4 pt-4 pb-[calc(2rem+var(--nav-bottom))] md:pt-8 sm:px-6 md:pr-12 lg:px-10">
        {/* nav-parked: with something parked here, the honeycomb is a row. */}
        {/* A phone folds NEEDS YOU and Discovery's left column into two chips; each opens as a sheet from below. */}
        {primaryTab === 'DISCOVERY' && (
          <div className="phone-chips mb-3 flex flex-wrap gap-2 md:hidden">
            <button type="button" className="phone-chip chip-needs" onClick={() => setSheet('needs')}>
              <span className="text-amber-300">●</span> NEEDS YOU{parkedCount ? ' · ' + parkedCount : ''}
            </button>
            <button type="button" className="phone-chip" onClick={() => setSheet('filters')}>
              FILTERS · LANES
            </button>
            {activeTab !== 'all' && (
              <button
                type="button"
                className="phone-chip border-phosphor/60 text-phosphor"
                aria-label={'Remove the lane filter ' + SECTIONS.find((s) => s.key === activeTab)?.label}
                onClick={() => setActiveTab('all')}
              >
                {SECTIONS.find((s) => s.key === activeTab)?.label} ✕
              </button>
            )}
          </div>
        )}
        {sheet && <div className="phone-sheet-shade md:hidden" onClick={closeSheet} aria-hidden />}
        <div
          className={'nav-parked mb-panel empty:hidden' + (primaryTab === 'DISCOVERY' ? ' phone-fold' : '')}
          data-open={sheet === 'needs' || undefined}
          role={sheet === 'needs' ? 'dialog' : undefined}
          aria-label={sheet === 'needs' ? 'Needs you' : undefined}
        >
          {sheet === 'needs' && sheetHead('NEEDS YOU')}
          <ParkedPanel onApplied={() => void fetchMatches()} onCount={setParkedCount} />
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
              className="grid grid-cols-1 items-start gap-panel lg:grid-cols-[280px_minmax(0,1fr)]"
            >
              <aside
                className={SIDEBAR + ' phone-fold'}
                data-open={sheet === 'filters' || undefined}
                role={sheet === 'filters' ? 'dialog' : undefined}
                aria-label={sheet === 'filters' ? 'Filters and lanes' : undefined}
              >
                {sheet === 'filters' && sheetHead('FILTERS · LANES')}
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
                                'block font-mono text-label font-bold tracking-label max-sm:tracking-[0.04em] ' +
                                (active ? 'text-phosphor' : 'text-ink-soft')
                              }
                            >
                              {s.label}
                            </span>
                            <span className="hidden text-label text-dim lg:block">{s.hint}</span>
                          </span>
                          <span
                            className={'font-mono text-2xl font-bold ' + (active ? 'text-phosphor' : 'text-ink-soft')}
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
                    <summary className="cursor-pointer px-4 py-3 font-mono text-label font-bold tracking-label text-ink-soft hover:text-phosphor">
                      HIDDEN BY FILTERS · {Object.values(hiddenBy).reduce((a, n) => a + n, 0)}
                    </summary>
                    <ul className="border-t border-phosphor/10 px-4 py-3 font-mono text-label text-dim">
                      {Object.entries(hiddenBy)
                        .filter(([, n]) => n > 0)
                        .sort((a, b) => b[1] - a[1])
                        .map(([k, n]) => (
                          <li key={k} className="flex justify-between py-0.5">
                            <span>{HIDDEN_LABELS[k] ?? k}</span>
                            <span className="text-ink-soft">{n}</span>
                          </li>
                        ))}
                    </ul>
                    <p className="px-4 pb-3 text-label text-dim">Counted on the pages loaded so far.</p>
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
                  bodyClassName="px-inset py-5"
                >
                  {seniority.years !== null && (
                    <p
                      className="mb-3 font-mono text-label tracking-label text-dim"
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
                          'border px-2.5 py-1.5 font-mono text-label font-bold tracking-label transition-colors ' +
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
                      <p className="mb-2 mt-4 font-mono text-label tracking-label text-dim">YOUR CITIES</p>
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
                                'border px-2.5 py-1.5 font-mono text-label font-bold tracking-label transition-colors ' +
                                (place === key
                                  ? 'border-phosphor bg-phosphor text-black'
                                  : count
                                    ? 'border-phosphor/20 text-dim hover:border-phosphor/50 hover:text-phosphor'
                                    : 'border-hud-amber/30 text-hud-amber hover:border-hud-amber')
                              }
                            >
                              {city.toUpperCase()} <span className="font-normal">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                      {emptyCity && (
                        <p className="mt-2 text-label leading-relaxed text-hud-amber">
                          No open jobs here yet. RADAR&apos;s company feeds rarely list smaller cities; local employers
                          come through Jooble, which needs its free API key (see the README).
                        </p>
                      )}
                    </>
                  )}
                  {topCities.length > 0 && (
                    <>
                      <p className="mb-2 mt-4 font-mono text-label tracking-label text-dim">WHERE YOUR MATCHES ARE</p>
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
                                'border px-2.5 py-1.5 font-mono text-label font-bold tracking-label transition-colors ' +
                                (place === key
                                  ? 'border-phosphor bg-phosphor text-black'
                                  : 'border-phosphor/20 text-dim hover:border-phosphor/50 hover:text-phosphor')
                              }
                            >
                              {city.toUpperCase()} <span className="font-normal">{count}</span>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <p className="mt-3 font-mono text-label leading-relaxed tracking-label text-dim">
                    {place === 'mine' ? myCities.join(' · ').toUpperCase() : 'SCORES USE YOUR PREFERENCE CITIES'}
                    {hiddenByLocation > 0 ? ' · ' + hiddenByLocation + ' HIDDEN' : ''}
                  </p>
                </HudPanel>

                <HudPanel
                  label="SIGNAL://QUALITY"
                  tone="info"
                  status="ALL LANES"
                  className={AFTER_LIST}
                  bodyClassName="space-y-3 px-inset py-5"
                >
                  {quality.map((q) => (
                    <div key={q.label} className="font-mono">
                      <div className="flex justify-between text-label tracking-label">
                        <span className="text-dim">
                          {q.label} <span className="text-dim">{q.hint}</span>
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
                    bodyClassName="px-inset py-5"
                  >
                    <p className="text-sm leading-relaxed text-dim">
                      One employer never floods this list: each shows its best {PER_COMPANY} roles, one fewer per
                      application you sent there, none after {PER_COMPANY}. Pick a company to see all its roles.
                    </p>
                    <ul className="mt-3 font-mono text-label">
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
                              <span className="truncate capitalize text-ink-soft transition-colors group-hover:text-phosphor">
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
                {/* A phone's bar names the section already: the title's room goes to the first card. */}
                <div className="max-md:hidden">
                  <PageTitle kicker="// DISCOVERY" title="Live signals">
                    New matches from the latest scan{' '}
                    {activeTab === 'all'
                      ? 'across every lane'
                      : `in the ${SECTIONS.find((s) => s.key === activeTab)?.label} lane`}
                    , strongest first.
                  </PageTitle>
                </div>
                {focused ? (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-phosphor/30 bg-phosphor/[0.04] px-4 py-3 font-mono text-label tracking-label">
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
                        className="border border-phosphor/30 px-4 py-2 font-mono text-label tracking-label text-phosphor-low hover:text-phosphor"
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
                        className="border border-phosphor/40 px-4 py-2 font-mono text-label font-bold tracking-label text-phosphor hover:bg-phosphor/10"
                      >
                        RESET FILTERS
                      </button>
                    </div>
                    {hasMore && <ShowMore left={0} onMore={() => {}} more={loadMore} busy={loadingMore} />}
                  </EmptyState>
                ) : (
                  <div className="space-y-panel">
                    {top.length > 0 && (
                      <div className="space-y-panel border-l-2 border-phosphor/60 pl-3 sm:pl-4">
                        <p className="font-mono text-label tracking-label text-phosphor">
                          TOP {top.length} · STRONGEST MATCHES
                        </p>
                        <AnimatePresence>{top.map(discoveryCard)}</AnimatePresence>
                      </div>
                    )}
                    {top.length > 0 && rest.length > 0 && (
                      <p className="pt-2 font-mono text-label tracking-label text-dim">ALL OTHER MATCHES, BEST FIRST</p>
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
              className="grid grid-cols-1 items-start gap-panel lg:grid-cols-[280px_minmax(0,1fr)]"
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
                                'block font-mono text-label font-bold tracking-label max-sm:tracking-[0.04em] ' +
                                (active ? 'text-phosphor' : 'text-ink-soft')
                              }
                            >
                              {lane.label}
                            </span>
                            <span className="hidden text-label text-dim lg:block">{lane.hint}</span>
                          </span>
                          <span
                            className={'font-mono text-xl font-bold ' + (active ? 'text-phosphor' : 'text-ink-soft')}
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
                  bodyClassName="px-inset py-5"
                >
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-5 font-mono">
                    {vaultStats.map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-label tracking-label text-dim">{k}</dt>
                        <dd className="mt-1 text-2xl font-bold text-phosphor">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <Link
                    href="/settings#auto-vault"
                    className="mt-5 block border-t border-phosphor/10 pt-4 font-mono text-label tracking-label text-phosphor-mid transition-colors hover:text-phosphor"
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
                        className="group/run flex w-full shrink-0 items-center justify-center gap-3 rounded-full border border-phosphor bg-phosphor/10 py-3.5 font-mono text-xs font-bold tracking-label text-phosphor shadow-[0_0_28px_rgb(var(--glow)/0.3)] transition-all hover:bg-phosphor hover:text-black sm:w-auto sm:px-10"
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
                        className="border border-phosphor/40 px-4 py-2 font-mono text-label font-bold tracking-label text-phosphor hover:bg-phosphor/10"
                      >
                        RESET FILTERS
                      </button>
                    </div>
                  </EmptyState>
                ) : (
                  <div className="space-y-panel">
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
              className="grid grid-cols-1 items-start gap-panel lg:grid-cols-[280px_minmax(0,1fr)]"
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
                  bodyClassName="space-y-3 px-inset py-5"
                >
                  {engine === null && (
                    <p className="font-mono text-sm leading-relaxed text-hud-red">
                      OVERCLOCK needs an AI key. Add one in{' '}
                      <Link href="/settings#ai-keys" className="underline underline-offset-4 hover:text-white">
                        Settings
                      </Link>{' '}
                      (Groq and Google Gemini have free ones).
                    </p>
                  )}
                  {engine && <p className="font-mono text-label tracking-label text-dim">MODEL · {engine.model}</p>}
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
                  bodyClassName="px-inset py-5"
                >
                  {gapRadar.length === 0 ? (
                    <p className="text-sm text-dim">No repeated gaps across your near-misses.</p>
                  ) : (
                    <>
                      <ul className="space-y-2 font-mono text-xs">
                        {gapRadar.map(([skill, count]) => (
                          <li key={skill} className="flex items-center justify-between gap-3">
                            <span className="uppercase tracking-label text-hud-amber">{skill}</span>
                            <span className="text-dim">
                              {count} job{count > 1 ? 's' : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-4 text-sm leading-relaxed text-dim">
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
                    <HudPanel
                      label="OVERCLOCK://OFFLINE"
                      status="MIGRATION NEEDED"
                      tone="warn"
                      bodyClassName="px-inset py-5"
                    >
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
                  <div className="space-y-panel">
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
              <div className="space-y-panel">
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
                  <HudPanel label="OPS://OFFLINE" status="MIGRATION NEEDED" tone="warn" bodyClassName="px-inset py-5">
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
                      return cameFrom(m, opsFrom) && words.every((w) => hay.includes(w));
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
                          <span className="font-mono text-label font-bold tracking-label text-phosphor">SEARCH://</span>
                          <input
                            type="search"
                            value={opsQuery}
                            onChange={(e) => setOpsQuery(e.target.value)}
                            placeholder="company, role, city, stage, note…"
                            aria-label="Search your applications"
                            className="min-w-0 flex-1 bg-transparent font-mono text-sm text-white outline-none placeholder:text-dim"
                          />
                          {opsQuery && (
                            <span className="font-mono text-label text-dim">
                              {lanes.reduce((n, [k, , items]) => n + (k === 'attention' ? 0 : items.length), 0)} found
                            </span>
                          )}
                        </label>
                        <OpsSources applied={applied} pick={opsFrom} onPick={setOpsFrom} />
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
                                  borderColor: on ? c : wash(c, 20),
                                  boxShadow: on
                                    ? `0 0 0 1px ${c}, 0 0 28px ${wash(c, 25)}, inset 0 0 24px ${wash(c, 8)}`
                                    : 'none',
                                }}
                              >
                                {on && (
                                  <motion.span
                                    layoutId="ops-lane"
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: `linear-gradient(135deg, ${wash(c, 13)}, transparent 70%)` }}
                                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                                  />
                                )}
                                <span className="relative flex items-center justify-between">
                                  <motion.span
                                    key={on ? 'on' : 'off'}
                                    initial={on ? { rotateX: -90, opacity: 0 } : false}
                                    animate={{ rotateX: 0, opacity: 1 }}
                                    transition={{ duration: 0.35 }}
                                    className="font-mono text-2xl font-bold"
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
                                    'relative mt-1 block font-mono text-label tracking-label ' +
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
                            style={{ borderColor: wash(color, 33), boxShadow: `inset 0 1px 0 ${color}` }}
                          >
                            <div
                              className="mb-4 flex items-center justify-between gap-3 border-b pb-3"
                              style={{ borderColor: wash(color, 20) }}
                            >
                              <p className="font-mono text-label font-bold tracking-label" style={{ color }}>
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
                              <p className="-mt-2 mb-4 font-mono text-label leading-relaxed tracking-label text-dim">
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
                                    {m.id.startsWith('outreach:') ? (
                                      <OutreachCard match={m} />
                                    ) : (
                                      <OpsCard
                                        match={m}
                                        loadSent={(id) => loadSent(api, id)}
                                        editable={opsReady}
                                        onStage={setStage}
                                        onNotes={setNotes}
                                        onAction={onAction}
                                        onOpen={setBriefingId}
                                      />
                                    )}
                                  </motion.div>
                                ))}
                              </div>
                            ) : (
                              <p className="py-10 text-center font-mono text-label tracking-label text-dim">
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

      <UplinkEdge turns={turns} onLeave={passTurn} />
      <SectionBar items={barNav} active={primaryTab} onOpen={openSection} />
      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        items={moreNav}
        active={primaryTab}
        onOpen={openSection}
      />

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

      <Toast notice={notice} onClose={closeNotice} aboveNav />
    </div>
  );
}
