'use client';

import { AGE_DAYS, DEFAULT_AGE_DAYS } from '@/lib/discovery/age';
import { MAX_YEARS } from '@/lib/discovery/max-years';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserButton, useUser } from '@clerk/nextjs';
import { AnimatePresence, motion } from 'framer-motion';
import { useApi } from '@/lib/hooks/use-api';
import { keepResumeFile, useKeptResume } from '@/lib/apply/client';
import type { SettingsProfile } from '@/types';
import { BackKey, SaveLamp } from '@/components/hud/HeadKeys';
import { RadarLogo } from '@/components/hud/RadarLogo';
import { HudPanel, SignalTrace, StatusLight } from '@/components/hud/Hud';
import { SwitchTrack } from '@/components/hud/SwitchTrack';
import { Toast, type Notice } from '@/components/hud/Toast';
import { MAX_DREAM_COMPANIES, resumeProblem } from '@/lib/validate';
import { useEscapeTo } from '@/lib/hooks/use-escape';
import { GmailLink } from '@/components/settings/GmailLink';
import { TargetImport } from '@/components/settings/TargetImport';
import { PortfolioSection } from '@/components/settings/PortfolioSection';
import { LookPicker } from '@/components/looks/LookPicker';
import { ReconLookPicker } from '@/components/recon/ReconLookPicker';
import type { SavedLook } from '@/lib/scout/look';
import { ResumeAuditView } from '@/components/settings/ResumeAuditView';
import { ApplicationKitSection } from '@/components/settings/ApplicationKitSection';
import { CountrySelect } from '@/components/hud/CountrySelect';
import { cityList, TOP_CITIES } from '@/components/onboarding/constants';
import { ExtensionAnswers } from '@/components/settings/ExtensionAnswers';
import { JsearchSource } from '@/components/settings/JsearchSource';
import { AgentKeys } from '@/components/settings/AgentKeys';
import { AiKeys, useAiKeys } from '@/components/settings/AiKeys';
import { PlanCard } from '@/components/settings/PlanCard';
import { MyAnswers } from '@/components/settings/MyAnswers';
import { OpenQuestions } from '@/components/settings/OpenQuestions';
import { ScanConsole, type ScanDone } from '@/components/dashboard/ScanConsole';
import { countryFrom, isAnywhere, tidyPlaces } from '@/lib/geo/city-companies';

interface CityCompany {
  name: string;
  tier: string;
  openJobs: number;
  tracked: boolean;
}

const CITY_SUGGESTIONS = [
  'Bangalore',
  'Hyderabad',
  'Pune',
  'Chennai',
  'Mumbai',
  'Gurugram',
  'Noida',
  'Delhi',
  'Kolkata',
  'Remote',
  'Worldwide',
];
const ROLE_SUGGESTIONS = [
  'AI Engineer',
  'AI Product Engineer',
  'Software Engineer',
  'ML Engineer',
  'GenAI Engineer',
  'Full Stack Engineer',
  'Backend Engineer',
  'Frontend Engineer',
  'Data Scientist',
  'Data Engineer',
];

/** "React, Python; SQL" → ['React', 'Python', 'SQL'] */
const splitInput = (v: string) =>
  v
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Append items that are not already in the list (case-insensitive), keeping order. */
function addUnique(list: string[], items: string[]) {
  const seen = new Set(list.map((x) => x.toLowerCase()));
  const out = [...list];
  for (const item of items) {
    if (seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    out.push(item);
  }
  return out;
}

/** Tag input: Enter or comma adds (comma-separated paste adds several), Backspace on empty removes the last. */
function ChipInput({
  values,
  onChange,
  placeholder,
  max = 100,
  suggestions = [],
  suggestionLabel,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  max?: number;
  suggestions?: string[];
  suggestionLabel?: string;
}) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const full = values.length >= max;
  const commit = () => {
    const items = splitInput(draft);
    setDraft('');
    if (items.length) onChange(addUnique(values, items).slice(0, max));
  };
  const open = suggestions.filter((s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()));

  return (
    <div>
      <div
        onClick={() => inputRef.current?.focus()}
        className="flex min-h-[48px] cursor-text flex-wrap items-center gap-2 border border-phosphor/25 bg-black/60 p-2 transition-colors focus-within:border-phosphor/70 focus-within:shadow-[0_0_18px_rgb(var(--glow)/0.12)]"
      >
        {values.map((v) => (
          <span
            key={v}
            className="flex items-center gap-2 border border-phosphor/40 bg-phosphor/10 px-2 py-1 font-mono text-label uppercase tracking-wider text-phosphor"
          >
            {v}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(values.filter((x) => x !== v));
              }}
              aria-label={'Remove ' + v}
              className="relative text-phosphor-mid transition-colors after:absolute after:-inset-3 after:content-[''] hover:text-hud-red"
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={draft}
          disabled={full}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Backspace' && !draft && values.length) {
              onChange(values.slice(0, -1));
            }
          }}
          placeholder={full ? 'Limit reached' : values.length ? 'Add more…' : placeholder}
          className="min-w-[10rem] flex-1 bg-transparent px-1 py-1 font-mono text-sm text-phosphor placeholder:text-dim focus:outline-none"
        />
        {draft.trim() && (
          <button
            type="button"
            onClick={commit}
            className="bg-phosphor px-3 py-1 font-mono text-label font-bold tracking-label text-black"
          >
            ADD
          </button>
        )}
      </div>
      <p className="mt-2 font-mono text-label tracking-wider text-dim">
        Enter or comma to add · paste a comma list · Backspace removes the last
      </p>
      {open.length > 0 && !full && (
        <div className="mt-4">
          {suggestionLabel && <p className="mb-2 font-mono text-label tracking-label text-dim">{suggestionLabel}</p>}
          <div className="flex flex-wrap gap-1.5">
            {open.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onChange(addUnique(values, [s]).slice(0, max))}
                className="border border-dashed border-phosphor/25 px-2 py-1 font-mono text-label text-phosphor-mid transition-colors hover:border-phosphor hover:text-phosphor"
              >
                + {s}
              </button>
            ))}
            {open.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(addUnique(values, open).slice(0, max))}
                className="border border-phosphor/50 px-2 py-1 font-mono text-label font-bold tracking-wider text-phosphor transition-colors hover:bg-phosphor/10"
              >
                ++ ADD ALL
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Section({
  id,
  n,
  name,
  status,
  tone,
  hint,
  className = '',
  children,
}: {
  id: string;
  n: string;
  name: string;
  status?: string;
  tone?: 'ok' | 'warn' | 'alert' | 'info' | 'idle';
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <HudPanel
      id={id}
      label={`CONFIG://${n} · ${name}`}
      status={status}
      tone={tone}
      className={'min-w-0 scroll-mt-24 ' + className}
    >
      {hint && <p className="-mt-1 mb-5 text-sm leading-relaxed text-dim">{hint}</p>}
      {children}
    </HudPanel>
  );
}

/** How complete the profile is, and what to fill in next for better matches. */
function profileChecks(profile: SettingsProfile, cities: string[], dream: string[]) {
  return [
    { id: 'roles', label: 'Target roles set', done: profile.target_roles.length > 0, weight: 20 },
    { id: 'skills', label: '5+ skills confirmed', done: profile.skills.length >= 5, weight: 25 },
    { id: 'resume', label: 'Resume on file', done: profile.has_resume, weight: 25 },
    { id: 'locations', label: 'Cities chosen', done: cities.length > 0, weight: 15 },
    { id: 'companies', label: '3+ dream companies', done: dream.length >= 3, weight: 15 },
  ];
}

const INDEX = [
  ['roles', 'TARGET_ROLES'],
  ['skills', 'SKILLS'],
  ['resume', 'RESUME'],
  ['portfolio', 'PORTFOLIO'],
  ['kit', 'APPLICATION_KIT'],
  ['experience', 'EXPERIENCE'],
  ['locations', 'LOCATIONS'],
  ['auto-vault', 'AUTOPILOT'],
  ['companies', 'DREAM_COMPANIES'],
  ['identity', 'IDENTITY'],
  ['gmail', 'GMAIL_LINK'],
  ['targets', 'TARGETS'],
  ['ai-keys', 'AI_KEYS'],
  ['agent-keys', 'AGENT_KEYS'],
];

export default function SettingsPage() {
  const { user } = useUser();
  const api = useApi();
  const router = useRouter();
  useEscapeTo('/dashboard');

  const [profile, setProfile] = useState<SettingsProfile | null>(null);
  const [dream, setDream] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const resumePdf = useKeptResume();
  // Only a profile that is not there sends you to onboarding; a failed load offers a retry instead.
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Counts the answers saved under OPEN QUESTIONS, so MY ANSWERS below reads its list again.
  const [answered, setAnswered] = useState(0);
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  /** What changed since the last SAVE or rescan, for the save bar. */
  const [dirty, setDirty] = useState<string[]>([]);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [name, setName] = useState('');
  const [cityCompanies, setCityCompanies] = useState<CityCompany[]>([]);
  const [companyFilter, setCompanyFilter] = useState('');
  /** The look of Recon's inbox; null where Recon is not switched on. */
  const [recon, setRecon] = useState<SavedLook | null>(null);

  const queue = useRef<Promise<void>>(Promise.resolve());
  const failedRef = useRef(false);
  const markSaved = useCallback((label: string) => {
    setSavedAt(Date.now());
    setDirty((d) => (d.includes(label) ? d : [...d, label]));
  }, []);
  const inFlight = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const closeNotice = useCallback(() => setNotice(null), []);
  const aiKeys = useAiKeys(setNotice);
  // A link to one section (/settings#gmail) opens the page before its sections are there.
  const ready = !!profile && !!aiKeys.state;
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [ready]);
  // Lets a failed save's RETRY button call the latest save without save referencing itself.
  const retryRef = useRef<(patch: Record<string, unknown>, label: string) => void>(() => {});

  const load = useCallback(async () => {
    try {
      const r = await api('/api/settings');
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
      if (!d.profile) {
        setMissing(true);
        setLoadError('No profile yet. Complete onboarding once, then edit everything here.');
      }
      setProfile(d.profile);
      setName(d.profile?.full_name || '');
      setDream(d.dreamCompanies || []);
      setRecon(d.recon ?? null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  // Saves run one at a time, in order, so a slow request can never overwrite a newer change.
  const save = useCallback(
    (patch: Record<string, unknown>, label: string) => {
      inFlight.current += 1;
      setPending(inFlight.current);
      queue.current = queue.current.then(async () => {
        try {
          const res = await api('/api/settings', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(patch),
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(d.error || 'HTTP ' + res.status);
          setFailed(false);
          failedRef.current = false;
          setChanged(true);
          markSaved(label);
          // A new bar, maximum or country moves jobs in and out of the Vault on the spot; say how many went each way.
          // Those over the maximum are hidden in Discovery too, so they did not go back there.
          const max = 'max_exp_years' in patch;
          const moved = d.vault as { added: number; removed: number } | null;
          if (moved && (moved.added || moved.removed)) {
            const jobs = (n: number) => n + (n === 1 ? ' job' : ' jobs');
            const went = [
              moved.added && jobs(moved.added) + ' moved into your Vault',
              moved.removed &&
                (moved.added ? moved.removed : jobs(moved.removed)) +
                  (max ? ' left your Vault' : ' went back to Discovery'),
            ].filter(Boolean);
            setNotice({
              tone: 'ok',
              text: `${'country' in patch ? 'Country saved' : max ? 'Max experience saved' : `Bar at ${d.profile?.vault_min_score ?? patch.vault_min_score}%`}: ${went.join(' and ')}.`,
            });
          }
          // Take the server's copy only once nothing newer is queued behind this save.
          if (inFlight.current === 1 && d.profile) setProfile(d.profile);
        } catch (err) {
          setFailed(true);
          failedRef.current = true;
          setNotice({
            tone: 'alert',
            text: `${label} not saved (${err instanceof Error ? err.message : 'network error'}). Showing what is stored.`,
            action: { label: 'RETRY', run: () => retryRef.current(patch, label) },
          });
          await load();
        } finally {
          inFlight.current -= 1;
          setPending(inFlight.current);
        }
      });
    },
    [api, load, markSaved],
  );

  useEffect(() => {
    retryRef.current = save;
  }, [save]);

  /** Optimistic local update + queued save. */
  const update = useCallback(
    (fields: Partial<SettingsProfile>, patch: Record<string, unknown>, label: string) => {
      setProfile((p) => (p ? { ...p, ...fields } : p));
      save(patch, label);
    },
    [save],
  );

  const cities = tidyPlaces((profile?.location || '').split(','));
  const citiesKey = cities.join('|');
  // What RADAR takes for an account that never said.
  const country = countryFrom(profile?.country) ?? countryFrom('IN')!;
  const near = TOP_CITIES[cityList(country.code) ?? ''] ?? [];

  // Companies really present in the selected cities.
  useEffect(() => {
    if (loading) return;
    const list = citiesKey ? citiesKey.split('|') : [];
    const remote = list.some((c) => c.toLowerCase() === 'remote');
    const real = list.filter((c) => c.toLowerCase() !== 'remote' && !isAnywhere(c));
    if (!real.length && !remote) return;
    const params = new URLSearchParams({ cities: real.join(','), ...(remote ? { remote: '1' } : {}) });
    let cancelled = false;
    api('/api/companies?' + params)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setCityCompanies(d.companies || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, citiesKey, loading]);

  const setCities = (list: string[]) => {
    const next = tidyPlaces(list).join(', ');
    update({ location: next }, { location: next }, 'Locations');
  };
  const toggleDream = (company: string) => {
    if (!dream.includes(company) && dream.length >= MAX_DREAM_COMPANIES)
      return setNotice({
        tone: 'info',
        text: `Up to ${MAX_DREAM_COMPANIES} dream companies. Remove one to add another.`,
      });
    const next = dream.includes(company) ? dream.filter((d) => d !== company) : [...dream, company];
    setDream(next);
    save({ dream_companies: next }, 'Dream companies');
  };

  const uploadResume = async (file: File) => {
    const problem = resumeProblem(file);
    if (problem) return setNotice({ tone: 'alert', text: problem });
    setUploading(true);
    try {
      await queue.current;
      const fd = new FormData();
      fd.append('resume', file);
      const res = await api('/api/settings/resume', { method: 'POST', body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'HTTP ' + res.status);
      await keepResumeFile(file); // the PDF one-click apply attaches when a job has no tailored resume
      setProfile(d.profile);
      setChanged(true);
      markSaved('Resume');
      setNotice({
        tone: 'ok',
        text: `Resume updated · ${d.profile.resume_skills.length} skills detected and merged into your profile.`,
      });
    } catch (err) {
      setNotice({ tone: 'alert', text: 'Upload failed: ' + (err instanceof Error ? err.message : String(err)) });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // RESCAN opens SCAN://LIVE once every queued save has landed, so the scan uses the newest profile.
  const [scanRun, setScanRun] = useState(0);
  const rescan = async () => {
    setRescanning(true);
    await queue.current;
    setScanRun((n) => n + 1);
  };
  const onScanFinished = (done: ScanDone) => {
    setRescanning(false);
    setChanged(false);
    setDirty([]);
    setNotice({
      tone: 'ok',
      text: done.total
        ? `Rescored ${done.total} jobs · ${done.vaulted} new in your Vault.`
        : done.message || 'No jobs indexed yet.',
      action: { label: 'OPEN DASHBOARD', run: () => router.push('/dashboard') },
    });
  };
  const onScanFailed = (error: string) => {
    setRescanning(false);
    setNotice({ tone: 'alert', text: 'Rescan failed: ' + error });
  };

  /** SAVE: every change is already on its way; wait for the last write, then confirm it landed. */
  const confirmSave = async () => {
    await queue.current;
    if (failedRef.current) return;
    setDirty([]);
    setNotice({
      tone: 'ok',
      text: 'Preferences saved. Rescan to rescore every open job with them.',
      action: { label: 'RESCAN', run: () => void rescan() },
    });
  };
  const showBar = pending > 0 || failed || dirty.length > 0;

  const syncState = <SaveLamp state={pending > 0 ? 'busy' : failed ? 'failed' : 'saved'} />;

  const visibleCompanies = (cities.length ? cityCompanies : []).filter((c) =>
    c.name.toLowerCase().includes(companyFilter.toLowerCase()),
  );
  const suggestedSkills = (profile?.resume_skills || []).filter(
    (s) => !(profile?.skills || []).some((x) => x.toLowerCase() === s),
  );

  const checks = profile ? profileChecks(profile, cities, dream) : [];
  const strength = checks.reduce((sum, c) => sum + (c.done ? c.weight : 0), 0);

  const rescanPanel = (
    <HudPanel label="APPLY://RESCAN" status={changed ? 'PENDING' : 'IN SYNC'} tone={changed ? 'warn' : 'ok'}>
      <p className="text-sm leading-relaxed text-dim">
        {changed
          ? 'Your profile changed. Rescan to rescore every open job with it now.'
          : 'The next scheduled scan uses this profile. Rescan any time to see results now.'}
      </p>
      <button
        type="button"
        onClick={rescan}
        disabled={rescanning || uploading}
        className="mt-4 flex w-full items-center justify-center gap-2 bg-phosphor px-6 py-3 font-mono text-xs font-bold tracking-label text-black shadow-[0_0_20px_rgb(var(--glow)/0.3)] transition-colors hover:bg-phosphor-hi disabled:cursor-wait disabled:bg-phosphor/40"
      >
        {rescanning && <span className="h-3 w-3 animate-spin rounded-full border-2 border-black/30 border-t-black" />}
        {rescanning ? 'RESCANNING' : '[ RESCAN NOW ]'}
      </button>
    </HudPanel>
  );

  return (
    <div className="relative min-h-screen bg-void">
      <ExtensionAnswers />
      <div className="hud-grid pointer-events-none fixed inset-0" aria-hidden="true" />

      <header className="sticky top-0 z-40 border-b border-phosphor/15 bg-black/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-10">
          <Link href="/" aria-label="RADAR home" className="transition-opacity hover:opacity-85">
            <RadarLogo />
          </Link>
          <div className="flex items-center gap-3">
            {profile && <span className="hidden sm:inline">{syncState}</span>}
            <BackKey esc />
            <UserButton
              appearance={{ elements: { userButtonAvatarBox: 'h-8 w-8 rounded-none border border-phosphor/40' } }}
            />
          </div>
        </div>
      </header>

      <main
        className={'relative mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-10' + (showBar ? ' pb-40 sm:pb-28' : '')}
      >
        <div>
          <p className="font-mono text-label tracking-label text-phosphor-mid">{'// PREFERENCES'}</p>
          <div className="mt-2 flex items-baseline gap-4">
            <h1 className="font-mono text-3xl font-bold tracking-tight text-white sm:text-4xl">
              SYSTEM_CONFIG<span className="caret-blink text-phosphor">_</span>
            </h1>
            <SignalTrace />
          </div>
          <p className="mt-2 text-sm text-dim">Every change saves instantly. Rescan to apply it to every open job.</p>
          {profile && <div className="mt-3 sm:hidden">{syncState}</div>}
        </div>

        {loading ? (
          <div className="mt-8 grid gap-panel lg:grid-cols-[300px_minmax(0,1fr)]" aria-busy="true">
            <div className="hidden h-96 animate-pulse border border-phosphor/10 bg-phosphor/[0.03] lg:block" />
            <div className="grid gap-panel xl:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-56 animate-pulse border border-phosphor/10 bg-phosphor/[0.03]" />
              ))}
            </div>
          </div>
        ) : !profile ? (
          <div className="mt-8 max-w-xl">
            <HudPanel label="CONFIG://ERROR" status={missing ? 'NO PROFILE' : 'LOAD FAILED'} tone="alert">
              <p className="text-sm text-hud-red">{loadError || 'No profile found.'}</p>
              {missing ? (
                <Link
                  href="/onboarding"
                  className="mt-3 inline-block py-1 font-mono text-xs tracking-label text-phosphor hover:underline"
                >
                  → RUN ONBOARDING
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setLoadError('');
                    void load();
                  }}
                  className="mt-3 inline-block py-1 font-mono text-xs tracking-label text-phosphor hover:underline"
                >
                  ↻ RETRY · your profile is safe, it just did not load
                </button>
              )}
            </HudPanel>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 items-start gap-panel lg:grid-cols-[300px_minmax(0,1fr)]">
            {/* Sticky beside the sections; on a short laptop it scrolls inside itself, above the save bar when it shows.
                The 12px padding (undone by the margin) keeps a look's shadows, tape and hover lift from being clipped.
                The gap sits above each block after the first, so the index, which a phone hides, leaves none behind. */}
            <aside
              className={
                'custom-scrollbar min-w-0 [&>*+*]:mt-panel lg:sticky lg:top-21 lg:-m-3 lg:overflow-y-auto lg:overscroll-contain lg:p-3 ' +
                (showBar ? 'lg:max-h-[calc(100dvh-9.5rem)]' : 'lg:max-h-[calc(100dvh-5.5rem)]')
              }
            >
              <HudPanel
                label="PROFILE://STRENGTH"
                status={strength >= 80 ? 'STRONG' : strength >= 50 ? 'PARTIAL' : 'WEAK'}
                tone={strength >= 80 ? 'ok' : strength >= 50 ? 'warn' : 'alert'}
              >
                <div className="flex items-end justify-between gap-3 font-mono">
                  <span className="text-5xl font-extrabold leading-none text-phosphor [text-shadow:0_0_20px_rgb(var(--glow)/0.35)]">
                    {strength}
                    <span className="text-xl">%</span>
                  </span>
                  <span className="text-label tracking-label text-dim">MATCH READINESS</span>
                </div>
                <div className="mt-4 h-1.5 bg-phosphor/10">
                  <div
                    className="h-full bg-phosphor shadow-[0_0_10px_var(--color-phosphor)] transition-[width] duration-500"
                    style={{ width: strength + '%' }}
                  />
                </div>
                <ul className="mt-4 space-y-0.5 font-mono text-xs max-sm:space-y-0">
                  {checks.map((c) => (
                    <li key={c.id}>
                      <a
                        href={'#' + c.id}
                        className={
                          'flex items-center justify-between gap-3 py-1 transition-colors max-sm:py-2 ' +
                          (c.done ? 'text-phosphor-low' : 'text-hud-amber hover:text-white')
                        }
                      >
                        <span>
                          {c.done ? '[x] ' : '[ ] '}
                          {c.label}
                        </span>
                        {!c.done && <span className="shrink-0 text-label tracking-label">FIX →</span>}
                      </a>
                    </li>
                  ))}
                </ul>
              </HudPanel>

              {rescanPanel}

              <nav
                aria-label="Preference sections"
                className="hidden border-l border-phosphor/15 pl-5 font-mono lg:block"
              >
                <p className="mb-3 text-label tracking-label text-dim">{'// INDEX'}</p>
                <ol className="space-y-2">
                  {INDEX.filter(([id]) => id !== 'ai-keys' || aiKeys.state?.available).map(([id, label], i) => (
                    <li key={id}>
                      <a
                        href={'#' + id}
                        className="block py-1 text-label tracking-label text-phosphor-mid transition-colors hover:text-phosphor"
                      >
                        <span className="text-dim">{String(i + 1).padStart(2, '0')} </span>
                        {label}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>

            <div className="grid grid-cols-1 gap-panel xl:grid-cols-2">
              <Section
                id="roles"
                n="01"
                name="TARGET_ROLES"
                status={profile.target_roles.length ? profile.target_roles.length + ' SET' : 'NONE'}
                tone={profile.target_roles.length ? 'ok' : 'warn'}
                hint="The roles you want. Any job whose title contains one of these gets +10, so they rise to the top."
              >
                <ChipInput
                  values={profile.target_roles}
                  max={8}
                  placeholder="e.g. AI Engineer, Software Engineer"
                  suggestions={ROLE_SUGGESTIONS}
                  suggestionLabel="QUICK ADD"
                  onChange={(next) => update({ target_roles: next }, { target_roles: next }, 'Target roles')}
                />
              </Section>

              <Section
                id="skills"
                n="02"
                name="SKILLS"
                status={profile.skills.length ? profile.skills.length + ' CONFIRMED' : 'FROM RESUME'}
                tone={profile.skills.length ? 'ok' : 'warn'}
                hint={
                  profile.skills.length
                    ? '40% of every score is how many of a job’s listed skills you have.'
                    : `Matching currently uses the ${profile.resume_skills.length} skills found in your resume. Add your own to take control.`
                }
              >
                <ChipInput
                  values={profile.skills}
                  placeholder="e.g. Python, LangChain, RAG, React"
                  suggestions={suggestedSkills}
                  suggestionLabel="DETECTED IN YOUR RESUME"
                  onChange={(next) => update({ skills: next }, { skills: next }, 'Skills')}
                />
              </Section>

              <Section
                id="resume"
                n="03"
                name="RESUME"
                status={profile.has_resume ? 'ON FILE' : 'MISSING'}
                tone={profile.has_resume ? 'ok' : 'alert'}
                hint="Your resume drives the semantic half of every score. Upload a new one any time; its skills are merged into yours."
              >
                {profile.has_resume && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border border-phosphor/40 bg-phosphor/[0.06] px-4 py-3 font-mono text-label tracking-label">
                    <span className="font-bold text-phosphor">
                      ✓ RESUME ON FILE · {profile.resume_skills.length} SKILLS READ FROM IT
                    </span>
                    {resumePdf !== undefined && (
                      <span className={'min-w-0 break-words ' + (resumePdf ? 'text-phosphor-low' : 'text-hud-amber')}>
                        {resumePdf
                          ? 'PDF FOR FORMS · ' + resumePdf
                          : 'PDF FOR FORMS · not in this browser: upload it once here'}
                      </span>
                    )}
                  </div>
                )}
                {profile.resume_audit && <ResumeAuditView audit={profile.resume_audit} />}
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void uploadResume(f);
                  }}
                  className={
                    'flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-6 py-10 text-center transition-colors ' +
                    (dragging
                      ? 'border-phosphor bg-phosphor/10'
                      : 'border-phosphor/30 hover:border-phosphor/70 hover:bg-phosphor/[0.03]')
                  }
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void uploadResume(f);
                    }}
                  />
                  <span className="font-mono text-sm font-bold tracking-label text-phosphor">
                    {uploading ? 'PARSING RESUME…' : profile.has_resume ? '[ REPLACE RESUME ]' : '[ UPLOAD RESUME ]'}
                  </span>
                  <span className="font-mono text-label tracking-wider text-dim">
                    PDF · max 4 MB · drop it here or click
                  </span>
                </label>
              </Section>

              <PortfolioSection
                portfolio={profile.portfolio}
                onSave={(next) => update({ portfolio: next }, { portfolio: next }, 'Portfolio')}
              />

              <ApplicationKitSection
                kit={profile.application_kit}
                country={country.name}
                onSave={(next) => update({ application_kit: next }, { application_kit: next }, 'Application Kit')}
              />

              <LookPicker />
              {recon && <ReconLookPicker saved={recon} />}

              <Section
                id="experience"
                n="06"
                name="EXPERIENCE"
                hint="Used to keep senior-only roles from crowding your feed."
              >
                <div className="grid grid-cols-2 border border-phosphor/25">
                  {[
                    { v: true, t: 'FRESHER / INTERN' },
                    { v: false, t: 'EXPERIENCED' },
                  ].map((o) => (
                    <button
                      key={o.t}
                      type="button"
                      aria-pressed={profile.is_fresher === o.v}
                      onClick={() =>
                        update(
                          { is_fresher: o.v, ...(o.v ? { experience_years: 0 } : {}) },
                          { is_fresher: o.v, ...(o.v ? { experience_years: 0 } : {}) },
                          'Experience',
                        )
                      }
                      className={
                        'py-3 font-mono text-xs font-bold tracking-label transition-colors first:border-r first:border-phosphor/25 ' +
                        (profile.is_fresher === o.v ? 'bg-phosphor text-black' : 'text-dim hover:text-phosphor')
                      }
                    >
                      {o.t}
                    </button>
                  ))}
                </div>
                {!profile.is_fresher && (
                  <div className="mt-5">
                    <div className="flex justify-between font-mono text-label tracking-label text-dim">
                      <span>YEARS OF EXPERIENCE</span>
                      <span className="text-phosphor">{profile.experience_years}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      value={profile.experience_years}
                      aria-label="Years of experience"
                      className="mt-1 -mb-1 h-6 w-full accent-phosphor"
                      onChange={(e) => setProfile({ ...profile, experience_years: Number(e.target.value) })}
                      onPointerUp={() => save({ experience_years: profile.experience_years }, 'Experience')}
                      onKeyUp={() => save({ experience_years: profile.experience_years }, 'Experience')}
                    />
                  </div>
                )}
                <label className="mt-6 flex flex-col items-start gap-3 border-t border-phosphor/10 pt-5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <span>
                    <span className="block text-sm text-ink">Max experience required</span>
                    <span className="mt-1 block text-sm leading-relaxed text-dim">
                      Hides jobs that ask for more years, and at 1 or 2 years also Senior, Lead, Manager and similar
                      titles. A job that gives no years stays, marked EXP NOT STATED. So does anything you saved or
                      applied to.
                    </span>
                  </span>
                  <select
                    value={profile.max_exp_years ?? ''}
                    disabled={!profile.max_exp_ready}
                    aria-label="Max experience required"
                    className="shrink-0 border border-phosphor/25 bg-black px-2 py-1 font-mono text-xs text-phosphor disabled:opacity-40"
                    onChange={(e) => {
                      const max = e.target.value ? Number(e.target.value) : null;
                      update({ max_exp_years: max }, { max_exp_years: max }, 'Max experience');
                    }}
                  >
                    <option value="">Any</option>
                    {MAX_YEARS.map((y) => (
                      <option key={y} value={y}>
                        Up to {y} year{y > 1 ? 's' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </Section>

              <Section
                id="locations"
                n="07"
                name="LOCATIONS"
                status={cities.length ? cities.length + ' CITIES' : 'NONE'}
                tone={cities.length ? 'ok' : 'alert'}
                hint="+5 for jobs in these cities, −25 for anywhere else. Add Remote if you want remote roles."
              >
                <ChipInput
                  values={cities}
                  placeholder="Add a city"
                  suggestions={country.code === 'IN' ? CITY_SUGGESTIONS : [...near, 'Remote', 'Worldwide']}
                  suggestionLabel="QUICK ADD"
                  onChange={setCities}
                />
                <label className="mt-6 flex flex-col items-start gap-3 border-t border-phosphor/10 pt-5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <span>
                    <span className="block text-sm text-ink">Country you live in</span>
                    <span className="mt-1 block text-sm leading-relaxed text-dim">
                      Jobs anywhere else count as abroad. HACK also uses it to answer forms: your right to work, visa
                      sponsorship and the currency of your pay.
                    </span>
                  </span>
                  <CountrySelect
                    value={country.code}
                    onChange={({ code, name }) => update({ country: name }, { country: code }, 'Country')}
                    className="max-w-full shrink-0 border border-phosphor/25 bg-black px-2 py-1 font-mono text-xs text-phosphor sm:w-56"
                  />
                </label>
              </Section>

              <Section
                id="auto-vault"
                n="08"
                name="AUTOPILOT"
                status={profile.auto_vault ? (profile.auto_overclock ? 'ARMED · OVERCLOCK' : 'ARMED') : 'OFF'}
                tone={profile.auto_vault ? 'ok' : 'idle'}
                hint="Matches at or above this score go to your Vault, except roles asking for more experience than you have. The rest stay in Discovery. A change here moves the jobs at once."
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={profile.auto_vault}
                  onClick={() =>
                    update({ auto_vault: !profile.auto_vault }, { auto_vault: !profile.auto_vault }, 'Auto-vault')
                  }
                  className="flex w-full items-center justify-between gap-4 text-left"
                >
                  <span className="text-sm text-ink">Save strong matches automatically</span>
                  <SwitchTrack on={profile.auto_vault} />
                </button>
                <div className={'mt-6 ' + (profile.auto_vault ? '' : 'opacity-40')}>
                  <div className="flex justify-between font-mono text-label tracking-label text-dim">
                    <span>MINIMUM MATCH SCORE</span>
                    <span className="text-phosphor">{profile.vault_min_score}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    step={5}
                    value={profile.vault_min_score}
                    disabled={!profile.auto_vault}
                    aria-label="Minimum match score for auto-vault"
                    className="mt-1 -mb-1 h-6 w-full accent-phosphor"
                    onChange={(e) => setProfile({ ...profile, vault_min_score: Number(e.target.value) })}
                    onPointerUp={() => save({ vault_min_score: profile.vault_min_score }, 'Minimum score')}
                    onKeyUp={() => save({ vault_min_score: profile.vault_min_score }, 'Minimum score')}
                  />
                </div>

                <label className="mt-6 flex items-center justify-between gap-4 border-t border-phosphor/10 pt-5">
                  <span>
                    <span className="block text-sm text-ink">Posting age in Discovery</span>
                    <span className="mt-1 block text-sm leading-relaxed text-dim">
                      New matches posted longer ago than this are hidden.
                    </span>
                  </span>
                  <select
                    value={profile.posting_max_age_days ?? DEFAULT_AGE_DAYS}
                    disabled={profile.posting_max_age_days == null}
                    aria-label="Posting age window"
                    className="border border-phosphor/25 bg-black px-2 py-1 font-mono text-xs text-phosphor disabled:opacity-40"
                    onChange={(e) => {
                      const days = Number(e.target.value);
                      update({ posting_max_age_days: days }, { posting_max_age_days: days }, 'Posting age');
                    }}
                  >
                    {AGE_DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d} days
                      </option>
                    ))}
                  </select>
                </label>

                <div className="mt-6 border-t border-phosphor/10 pt-5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!!profile.auto_overclock}
                    disabled={profile.auto_overclock === null}
                    onClick={() =>
                      update(
                        { auto_overclock: !profile.auto_overclock },
                        { auto_overclock: !profile.auto_overclock },
                        'Auto-OVERCLOCK',
                      )
                    }
                    className="flex w-full items-center justify-between gap-4 text-left disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span>
                      <span className="block text-sm text-ink">Auto-OVERCLOCK near misses</span>
                      <span className="mt-1 block text-sm leading-relaxed text-dim">
                        Every day the AI tailors your resume for the best matches between 50% and your bar; any that
                        project past the bar move into the Vault with the tailored CV attached. Each one is a paid API
                        call.
                      </span>
                    </span>
                    <SwitchTrack on={!!profile.auto_overclock} />
                  </button>
                  {profile.auto_overclock === null ? (
                    <p className="mt-3 font-mono text-label tracking-wider text-hud-amber">
                      Run migration 007 to switch this on.
                    </p>
                  ) : (
                    <div className={'mt-4 ' + (profile.auto_overclock ? '' : 'opacity-40')}>
                      <div className="flex justify-between font-mono text-label tracking-label text-dim">
                        <span>TAILORINGS PER DAY (MAX)</span>
                        <span className="text-phosphor">{profile.overclock_daily_cap}</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        value={profile.overclock_daily_cap}
                        disabled={!profile.auto_overclock}
                        aria-label="Auto-OVERCLOCK tailorings per day"
                        className="mt-1 -mb-1 h-6 w-full accent-phosphor"
                        onChange={(e) => setProfile({ ...profile, overclock_daily_cap: Number(e.target.value) })}
                        onPointerUp={() => save({ overclock_daily_cap: profile.overclock_daily_cap }, 'Daily cap')}
                        onKeyUp={() => save({ overclock_daily_cap: profile.overclock_daily_cap }, 'Daily cap')}
                      />
                    </div>
                  )}
                </div>
              </Section>

              <Section
                id="companies"
                n="09"
                name="DREAM_COMPANIES"
                status={dream.length + ' / ' + MAX_DREAM_COMPANIES}
                tone={dream.length ? 'ok' : 'idle'}
                className="xl:col-span-2"
                hint="Every open role at these companies is scored for you on each scan. ● = live jobs tracked · number = open roles now."
              >
                {dream.length > 0 && (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {dream.map((d) => (
                      <span
                        key={d}
                        className="flex items-center gap-2 bg-phosphor px-2 py-1 font-mono text-label font-bold tracking-wider text-black"
                      >
                        {d.toUpperCase()}
                        <button
                          type="button"
                          onClick={() => toggleDream(d)}
                          aria-label={'Remove ' + d}
                          className="relative after:absolute after:-inset-3 after:content-['']"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <input
                  value={companyFilter}
                  placeholder="Filter companies…"
                  aria-label="Filter companies"
                  onChange={(e) => setCompanyFilter(e.target.value)}
                  className="mb-3 w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-sm text-phosphor placeholder:text-dim focus:border-phosphor/70 focus:outline-none"
                />
                <div className="custom-scrollbar grid max-h-96 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                  {visibleCompanies.map((c) => {
                    const on = dream.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleDream(c.name)}
                        className={
                          'border px-3 py-2 text-left font-mono text-xs transition-colors ' +
                          (on
                            ? 'border-phosphor bg-phosphor/10 text-phosphor'
                            : 'border-phosphor/15 text-phosphor-mid hover:border-phosphor/50 hover:text-phosphor')
                        }
                      >
                        <span className="block truncate font-bold">
                          {c.tracked ? '● ' : ''}
                          {c.name}
                        </span>
                        <span className="block text-label text-dim">
                          {c.tier}
                          {c.openJobs ? ' · ' + c.openJobs + ' open' : ''}
                        </span>
                      </button>
                    );
                  })}
                  {!visibleCompanies.length && (
                    <p className="col-span-full font-mono text-sm text-dim">
                      {cities.length
                        ? 'No companies found for these cities yet.'
                        : 'Add a location to see companies there.'}
                    </p>
                  )}
                </div>
              </Section>

              <Section id="identity" n="10" name="IDENTITY" className="xl:col-span-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 font-mono text-label tracking-label text-dim">EMAIL</p>
                    <p className="break-all py-2 font-mono text-sm text-phosphor-low">
                      {user?.emailAddresses?.[0]?.emailAddress || '—'}
                    </p>
                  </div>
                  <label>
                    <span className="mb-2 block font-mono text-label tracking-label text-dim">NAME</span>
                    <input
                      value={name}
                      placeholder="Your name"
                      onChange={(e) => setName(e.target.value)}
                      onBlur={() => {
                        if (name.trim() !== (profile.full_name || ''))
                          update({ full_name: name.trim() }, { full_name: name }, 'Name');
                      }}
                      className="w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-sm text-phosphor placeholder:text-dim focus:border-phosphor/70 focus:outline-none"
                    />
                  </label>
                </div>
              </Section>

              <GmailLink onNotice={setNotice} />
              <TargetImport onNotice={setNotice} />
              <PlanCard onNotice={setNotice} />
              <JsearchSource onNotice={setNotice} />
              <AiKeys desk={aiKeys} onNotice={setNotice} />
              <AgentKeys onNotice={setNotice} />
              <OpenQuestions onNotice={setNotice} onSaved={() => setAnswered((n) => n + 1)} />
              <MyAnswers key={answered} onNotice={setNotice} />

              <Link
                href="/onboarding"
                className="block border border-phosphor/15 py-3 text-center font-mono text-label tracking-label text-dim transition-colors hover:border-phosphor/40 hover:text-phosphor xl:col-span-2"
              >
                REDO FULL ONBOARDING
              </Link>
            </div>
          </div>
        )}
      </main>

      {/* COMMIT://CONFIG — every change saves as you make it; this bar shows that, and SAVE confirms it landed. */}
      <AnimatePresence>
        {showBar && profile && (
          <motion.div
            initial={{ y: 90, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 90, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            className="fixed inset-x-0 bottom-0 z-40 border-t border-phosphor/30 bg-black/90 shadow-[0_-12px_40px_rgba(0,0,0,0.6)] backdrop-blur-md"
          >
            <div
              className={
                'absolute inset-x-0 top-0 h-px ' + (pending > 0 ? 'hud-flow' : failed ? 'bg-hud-red' : 'bg-phosphor/60')
              }
            />
            <div className="mx-auto flex max-w-[1440px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-10">
              <div className="min-w-0">
                <p className="font-mono text-label tracking-label text-dim">COMMIT://CONFIG</p>
                <div className="mt-1 flex min-w-0 items-center gap-3">
                  {pending > 0 ? (
                    <StatusLight tone="warn">
                      WRITING {pending} CHANGE{pending > 1 ? 'S' : ''}
                    </StatusLight>
                  ) : failed ? (
                    <StatusLight tone="alert">LAST CHANGE NOT SAVED · USE RETRY</StatusLight>
                  ) : (
                    <StatusLight tone="ok" pulse={false}>
                      SAVED
                      {savedAt ? ' · ' + new Date(savedAt).toLocaleTimeString([], { hour12: false }) : ''}
                    </StatusLight>
                  )}
                  {dirty.length > 0 && (
                    <span className="truncate font-mono text-label text-phosphor-mid">
                      {dirty.join(' · ').toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => void confirmSave()}
                  disabled={pending > 0 || uploading}
                  className="flex-1 border border-phosphor/50 px-5 py-2.5 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10 disabled:cursor-wait disabled:opacity-50 sm:flex-none"
                >
                  [ SAVE ]
                </button>
                <button
                  type="button"
                  onClick={() => void rescan()}
                  disabled={rescanning || uploading}
                  className="flex flex-1 items-center justify-center gap-2 bg-phosphor px-5 py-2.5 font-mono text-label font-bold tracking-label text-black shadow-[0_0_20px_rgb(var(--glow)/0.3)] transition-colors hover:bg-phosphor-hi disabled:cursor-wait disabled:bg-phosphor/40 sm:flex-none"
                >
                  {rescanning && (
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-black/30 border-t-black" />
                  )}
                  {rescanning ? 'RESCANNING' : 'SAVE & RESCAN'}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {scanRun > 0 && (
        <ScanConsole
          key={scanRun}
          onFinished={onScanFinished}
          onFailed={onScanFailed}
          onClose={() => {
            setScanRun(0);
            setRescanning(false);
          }}
        />
      )}

      <Toast notice={notice} onClose={closeNotice} raised={showBar} />
    </div>
  );
}
