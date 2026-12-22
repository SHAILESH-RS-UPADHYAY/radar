'use client';

// RECON://INBOX (internal name scout: the flag, the tables and /api/scout keep it): what your saved searches found.
// Y = yes (tailors and readies it for HACK), N = no, L = later, J / K = move. One card at a time on a phone, the
// whole list on a wide screen. RECON://SEARCHES below it adds, edits and removes the searches.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { HudPanel } from '@/components/hud/Hud';
import { useApi } from '@/lib/hooks/use-api';
import {
  DROPS,
  dropWords,
  EMPTY,
  formOf,
  money,
  PAY_CURRENCIES,
  REMOTE,
  summary,
  toBody,
  type Drop,
  type FullSearch,
  type Remote,
} from '@/lib/scout/search';

interface Item {
  id: string;
  status: string;
  coverage: number;
  flags: string[];
  match_id: string;
  /** The filter of its search that leaves it out today. */
  out: Drop | null;
  saved_searches: { name: string } | null;
  match_scores: {
    score: number;
    missing_skills: string[] | null;
    jobs: {
      title: string;
      location: string | null;
      employer: string | null;
      experience_required: string | null;
      companies: { name: string } | null;
    };
  };
}
const btn =
  'border px-3 py-2 font-mono text-[11px] font-bold tracking-[0.15em] transition-colors disabled:cursor-wait disabled:opacity-40';
const WARN: Record<string, string> = {
  ghost: 'GHOST? listed over 30 days',
  repost: 'REPOST: same role came back',
  'exp not stated': 'EXP NOT STATED: check the JD',
};
/** The years a job asks for, as its card says it; nothing when it states none. */
const years = (exp: string | null) => (exp ? (exp === 'fresher' ? 'fresher · ' : `asks ${exp} years · `) : '');
const input =
  'w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none aria-[invalid=true]:border-hud-red';

/** One box with its name above it and what to write below. `id` is also the field the server names in an error. */
function Field({ id, label, help, children }: { id: string; label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-mono text-[10px] tracking-[0.2em] text-phosphor/80">
        {label}
      </label>
      {children}
      {help && (
        <p id={id + '-help'} className="mt-1 text-xs leading-relaxed text-dim">
          {help}
        </p>
      )}
    </div>
  );
}

export default function ReconInbox() {
  const api = useApi();
  const [items, setItems] = useState<Item[] | null>(null);
  const [searches, setSearches] = useState<FullSearch[]>([]);
  // False until migration 045: the filters it adds cannot be saved, so their boxes stay hidden. Null: still loading.
  const [filters, setFilters] = useState<boolean | null>(null);
  const [off, setOff] = useState(false);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ text: string; field?: string } | null>(null);
  const [all, setAll] = useState(false);
  const formBox = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all(
      [api('/api/scout/inbox'), api('/api/scout/searches')].map((p) => p.catch(() => null)),
    );
    const inbox = a?.ok ? await a.json() : null;
    if (inbox && !inbox.available) return setOff(true);
    setItems(inbox?.items || []);
    if (!inbox) setNote('Could not load the inbox. Reload the page to try again.');
    const saved = b?.ok ? await b.json() : null;
    if (saved) {
      setSearches(saved.searches || []);
      setFilters(saved.filters !== false);
    }
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

  const shown = useMemo(() => (items || []).filter((i) => all || !i.out), [items, all]);
  // The card the keys act on, always the highlighted one: the list gets shorter as you decide or hide.
  const cur = Math.min(at, shown.length - 1);
  const left = (items || []).filter((i) => i.out);
  const leftBy: Partial<Record<Drop, number>> = {};
  for (const i of left) leftBy[i.out!] = (leftBy[i.out!] || 0) + 1;

  const decide = useCallback(
    async (item: Item, status: 'yes' | 'no' | 'later') => {
      setBusy(item.id);
      setNote(status === 'yes' ? 'Tailoring your resume and cover letter…' : '');
      const r = await api('/api/scout/inbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status }),
      }).catch(() => null);
      const out = await r?.json().catch(() => null);
      setBusy(null);
      // 409: closed or decided since the page was opened. Its card goes, and the note says why.
      if (!r?.ok && r?.status !== 409) return setNote('Could not save that. Try again.');
      if (!r.ok) setNote(`${item.match_scores.jobs.title}: ${out?.error}`);
      else if (status === 'yes')
        setNote(
          out.ready
            ? `Ready to apply: ${item.match_scores.jobs.title} is in the Vault. Open it there and press ↯ HACK.`
            : `${item.match_scores.jobs.title} is in the Vault, but its resume was not tailored: ${(out.error || 'something went wrong').replace(/\.$/, '')}. INFILTRATE there tries again.`,
        );
      setItems((list) =>
        (list || []).flatMap((i) => (i.id !== item.id ? [i] : r.ok && status === 'later' ? [{ ...i, status }] : [])),
      );
    },
    [api],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Ctrl+L and Ctrl+N are the browser's, and a letter in a dropdown picks its option.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (busy || !shown.length || (e.target as HTMLElement)?.closest('input, textarea, select')) return;
      const item = shown[cur];
      const k = e.key.toLowerCase();
      if (k === 'y') void decide(item, 'yes');
      else if (k === 'n') void decide(item, 'no');
      else if (k === 'l') void decide(item, 'later');
      else if (k === 'j') setAt(Math.min(cur + 1, shown.length - 1));
      else if (k === 'k') setAt(Math.max(cur - 1, 0));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [shown, cur, busy, decide]);

  const set = (change: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...change }));
  const reset = () => {
    setForm(EMPTY);
    setEditing(null);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaid(null);
    const r = await api('/api/scout/searches', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editing ? { id: editing, ...toBody(form) } : toBody(form)),
    }).catch(() => null);
    const out = r ? await r.json().catch(() => ({})) : {};
    setSaving(false);
    if (!r?.ok) {
      setSaid({ text: out.error || 'Could not save the search. Try again.', field: out.field });
      if (out.field) document.getElementById(out.field)?.focus();
      return;
    }
    setSaid({
      text: editing
        ? 'Saved. The next run looks through the last 7 days again with these filters.'
        : 'Saved. Recon looks for these jobs on its next run.',
    });
    reset();
    await load();
  };
  const edit = (s: FullSearch) => {
    setForm(formOf(s));
    setEditing(s.id);
    setSaid(null);
    formBox.current?.scrollIntoView({ block: 'nearest' });
    document.getElementById('terms')?.focus();
  };
  const remove = async (s: FullSearch) => {
    if (!confirm(`Remove "${s.name}"? Jobs it already found stay in the inbox.`)) return;
    const r = await api('/api/scout/searches?id=' + s.id, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) return setSaid({ text: 'Could not remove the search. Try again.' });
    if (editing === s.id) reset();
    await load();
  };

  if (off)
    return (
      <main className="mx-auto max-w-3xl px-4 py-10 font-mono text-sm text-dim">
        Recon is not switched on for this account.{' '}
        <Link href="/dashboard" className="text-phosphor underline">
          Back to the dashboard
        </Link>
      </main>
    );

  const box = (id: string, help = true) => ({
    id,
    className: input,
    'aria-describedby': help ? id + '-help' : undefined,
    'aria-invalid': said?.field === id || undefined,
  });
  const pay = toBody(form).payFloor;
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <Link href="/dashboard" className="font-mono text-[11px] tracking-[0.2em] text-phosphor/70 hover:text-phosphor">
        ← DASHBOARD
      </Link>
      <h1 className="text-2xl font-bold text-white">Recon inbox</h1>
      <p className="-mt-3 text-sm text-dim">
        Jobs your saved searches found since the last run. Y yes, N no, L later, J and K to move.
      </p>
      {note && (
        <p role="status" className="border border-phosphor/30 px-3 py-2 font-mono text-xs text-phosphor">
          {note}
        </p>
      )}

      <HudPanel label="RECON://INBOX" status={`${shown.length} WAITING`}>
        {!!left.length && (
          <div
            data-testid="left-out"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-phosphor/15 px-3 py-2"
          >
            <p className="min-w-0 font-mono text-[11px] leading-relaxed text-dim">
              <span className="text-phosphor">{left.length} found earlier, left out by your filters</span>:{' '}
              {dropWords(leftBy)}
            </p>
            <button
              type="button"
              aria-pressed={all}
              onClick={() => setAll(!all)}
              className={`${btn} border-phosphor/30 text-dim`}
            >
              {all ? 'HIDE THEM' : 'SHOW THEM'}
            </button>
          </div>
        )}
        {!items ? (
          <p className="font-mono text-xs text-dim">Loading…</p>
        ) : !shown.length ? (
          <p className="font-mono text-xs text-dim">Nothing waiting. Recon adds jobs here on each run.</p>
        ) : (
          <ul className="space-y-3">
            {shown.map((item, i) => {
              const job = item.match_scores.jobs;
              return (
                <li
                  key={item.id}
                  onClick={() => setAt(i)}
                  className={`border p-3 ${i === cur ? 'border-phosphor/70' : 'border-phosphor/15'}`}
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-bold text-white [overflow-wrap:anywhere]">{job.title}</span>
                    <span className="text-sm text-dim">{job.employer || job.companies?.name}</span>
                    {item.status === 'later' && <span className="font-mono text-[10px] text-hud-amber">LATER</span>}
                    {item.out && (
                      <span className="font-mono text-[10px] uppercase text-hud-red">Left out: {DROPS[item.out]}</span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-dim">
                    {job.location || 'location not given'} · {years(job.experience_required)}match{' '}
                    {item.match_scores.score} · your resume covers {item.coverage}% of its asks ·{' '}
                    {item.saved_searches?.name || 'saved search'}
                  </p>
                  {!!item.match_scores.missing_skills?.length && (
                    <p className="mt-1 text-xs text-dim [overflow-wrap:anywhere]">
                      Missing: {item.match_scores.missing_skills.slice(0, 6).join(', ')}
                    </p>
                  )}
                  {item.flags.map((f) => (
                    <span
                      key={f}
                      className="mr-2 mt-2 inline-block border border-hud-amber/50 px-2 py-0.5 font-mono text-[10px] text-hud-amber"
                    >
                      {WARN[f] || f}
                    </span>
                  ))}
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:flex">
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'yes')}
                      className={`${btn} border-phosphor bg-phosphor/15 text-phosphor`}
                    >
                      YES
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'no')}
                      className={`${btn} border-hud-red/60 text-hud-red`}
                    >
                      NO
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() => decide(item, 'later')}
                      className={`${btn} border-phosphor/30 text-dim`}
                    >
                      LATER
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </HudPanel>

      <HudPanel label="RECON://SEARCHES" status={`${searches.length} SAVED`}>
        <ul className="mb-6 space-y-2">
          {searches.map((s) => (
            <li
              key={s.id}
              className={`flex flex-wrap items-start justify-between gap-3 border px-3 py-2 ${editing === s.id ? 'border-phosphor/70' : 'border-phosphor/15'}`}
            >
              <div className="min-w-0 flex-1 basis-56 font-mono text-xs">
                <p className="text-phosphor [overflow-wrap:anywhere]">{s.name}</p>
                <p className="mt-0.5 leading-relaxed text-dim [overflow-wrap:anywhere]">{summary(s).join(' · ')}</p>
                {!s.terms.length && (
                  <p className="mt-1 text-hud-amber">
                    It takes any job title. Press EDIT and write the titles you want in JOB TITLES.
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  aria-label={'Edit ' + s.name}
                  onClick={() => edit(s)}
                  className={`${btn} border-phosphor/40 text-phosphor`}
                >
                  EDIT
                </button>
                <button
                  type="button"
                  aria-label={'Remove ' + s.name}
                  onClick={() => remove(s)}
                  className={`${btn} border-hud-red/50 text-hud-red`}
                >
                  REMOVE
                </button>
              </div>
            </li>
          ))}
        </ul>
        <form
          ref={formBox}
          onSubmit={submit}
          aria-labelledby="search-form"
          className="border-t border-phosphor/15 pt-5"
        >
          <h2 id="search-form" className="mb-4 font-mono text-[11px] tracking-[0.25em] text-phosphor">
            {editing ? 'EDIT SEARCH' : 'NEW SEARCH'}
          </h2>
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field id="name" label="SEARCH NAME" help="Your own label. Recon does not search for these words.">
              <input
                {...box('name')}
                required
                maxLength={80}
                placeholder="AI roles in Bangalore"
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </Field>
            <Field
              id="terms"
              label="JOB TITLES"
              help="Put commas between them. A job needs one of them in its title. Leave it empty for any title."
            >
              <input
                {...box('terms')}
                placeholder="AI engineer, ML engineer, LLM"
                value={form.terms}
                onChange={(e) => set({ terms: e.target.value })}
              />
            </Field>
            <Field id="places" label="PLACES" help="Put commas between them. Leave it empty for any place.">
              <input
                {...box('places')}
                placeholder="Bangalore, India, remote"
                value={form.places}
                onChange={(e) => set({ places: e.target.value })}
              />
            </Field>
            <Field id="minScore" label="LOWEST MATCH SCORE" help="0 to 100: how well the job fits your resume.">
              <input
                {...box('minScore')}
                type="number"
                required
                min={0}
                max={100}
                step={1}
                value={form.min}
                onChange={(e) => set({ min: e.target.value })}
              />
            </Field>
            {filters && (
              <>
                <Field
                  id="maxYears"
                  label="MAX EXPERIENCE"
                  help="Leaves out jobs that ask for more, and Senior, Lead, Manager and similar titles, unless you wrote that word in JOB TITLES. A job that gives no years stays, tagged EXP NOT STATED. If Settings has a lower maximum, that one counts."
                >
                  <select {...box('maxYears')} value={form.years} onChange={(e) => set({ years: e.target.value })}>
                    <option value="">Any</option>
                    <option value="0">Fresher, 0 years</option>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((y) => (
                      <option key={y} value={y}>
                        {y} year{y > 1 ? 's' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  id="remote"
                  label="REMOTE"
                  help="Remote from anywhere leaves out remote jobs tied to a country abroad."
                >
                  <select
                    {...box('remote')}
                    value={form.remote}
                    onChange={(e) => set({ remote: e.target.value as Remote })}
                  >
                    {Object.entries(REMOTE).map(([k, name]) => (
                      <option key={k} value={k}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  id="payFloor"
                  label="LOWEST PAY A YEAR"
                  help={
                    (typeof pay === 'number'
                      ? `${money(pay, form.currency)} a year.`
                      : 'Optional. The full yearly figure, such as 1000000 for 10 lakh.') +
                    ' A job that states no pay stays.'
                  }
                >
                  <div className="flex gap-2">
                    <input
                      {...box('payFloor')}
                      inputMode="numeric"
                      pattern="[0-9, ]*"
                      title="Digits only, such as 1000000"
                      placeholder="1000000"
                      value={form.pay}
                      onChange={(e) => set({ pay: e.target.value })}
                    />
                    <div className="w-24 shrink-0">
                      <select
                        {...box('payCurrency', false)}
                        aria-label="Pay currency"
                        value={form.currency}
                        onChange={(e) => set({ currency: e.target.value })}
                      >
                        {PAY_CURRENCIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </Field>
                <fieldset className="min-w-0">
                  <legend className="mb-1.5 font-mono text-[10px] tracking-[0.2em] text-phosphor/80">
                    VISA AND COMPANY
                  </legend>
                  {(
                    [
                      [
                        'visa',
                        'Jobs abroad must offer a visa or relocation',
                        'Jobs in India and open remote jobs stay either way.',
                      ],
                      ['ai', 'AI companies only', 'The companies on RADAR’s own AI list.'],
                    ] as const
                  ).map(([key, name, help]) => (
                    <label key={key} className="flex cursor-pointer items-start gap-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={form[key]}
                        onChange={(e) => set({ [key]: e.target.checked })}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-phosphor"
                      />
                      <span className="min-w-0 text-xs leading-relaxed text-ink">
                        {name}
                        <span className="block text-dim">{help}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </>
            )}
          </div>
          {filters === false && (
            <p className="mt-4 text-xs leading-relaxed text-dim">
              For now Recon keeps only jobs that ask for 2 years or less. More filters come with the next update.
            </p>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button disabled={saving} className={`${btn} flex-1 border-phosphor bg-phosphor/15 text-phosphor`}>
              {editing ? 'SAVE CHANGES' : 'SAVE SEARCH'}
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => {
                  reset();
                  setSaid(null);
                }}
                className={`${btn} border-phosphor/30 text-dim`}
              >
                CANCEL
              </button>
            )}
          </div>
          {/* Always there, so a screen reader hears what is written into it. */}
          <p role="status" className={`mt-3 text-xs leading-relaxed ${said?.field ? 'text-hud-red' : 'text-phosphor'}`}>
            {said?.text}
          </p>
        </form>
      </HudPanel>
    </main>
  );
}
