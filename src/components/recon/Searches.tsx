'use client';

// Recon's saved searches: the list, and the form that adds and edits one. Its classes read the same colour variables
// as the rest of RADAR, which the page's look sets (recon.css).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useApi } from '@/lib/hooks/use-api';
import {
  EMPTY,
  formOf,
  money,
  PAY_CURRENCIES,
  REMOTE,
  summary,
  toBody,
  type FullSearch,
  type Remote,
} from '@/lib/scout/search';

const btn =
  'border px-3 py-2 font-mono text-[11px] font-bold tracking-[0.15em] transition-colors disabled:cursor-wait disabled:opacity-40';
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

/** `onChange`: a search was saved or removed, so the inbox may show other jobs now. */
export function Searches({ onChange }: { onChange: () => void }) {
  const api = useApi();
  const [searches, setSearches] = useState<FullSearch[]>([]);
  // False until migration 045: the filters it adds cannot be saved, so their boxes stay hidden. Null: still loading.
  const [filters, setFilters] = useState<boolean | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ text: string; field?: string } | null>(null);
  const formBox = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    const r = await api('/api/scout/searches').catch(() => null);
    const saved = r?.ok ? await r.json() : null;
    if (!saved) return;
    setSearches(saved.searches || []);
    setFilters(saved.filters !== false);
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);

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
    onChange();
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
    onChange();
  };

  const box = (id: string, help = true) => ({
    id,
    className: input,
    'aria-describedby': help ? id + '-help' : undefined,
    'aria-invalid': said?.field === id || undefined,
  });
  const pay = toBody(form).payFloor;
  return (
    <section id="searches" aria-labelledby="searches-title" className="rc-card scroll-mt-4">
      <h2 id="searches-title" className="rc-card-title">
        Your searches <span className="text-dim">· {searches.length} saved</span>
      </h2>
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
      <form ref={formBox} onSubmit={submit} aria-labelledby="search-form" className="border-t border-phosphor/15 pt-5">
        <h3 id="search-form" className="mb-4 font-mono text-[11px] tracking-[0.25em] text-phosphor">
          {editing ? 'EDIT SEARCH' : 'NEW SEARCH'}
        </h3>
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
    </section>
  );
}
