import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import {
  defaultStatus,
  KIND_LABEL,
  KINDS,
  NewEntry,
  NOT_DONE,
  STATUSES,
  type Entry,
  type EntryPatch,
  type Kind,
  type Status,
} from '@/lib/outreach/entry';
import { danger, button, dayOf, field, label, momentOf, solid, statusLabel } from './shared';

const NAME = {
  person_name: 'PERSON',
  person_role: 'THEIR ROLE',
  company: 'COMPANY',
  job_title: 'JOB TITLE',
  person_profile_url: 'PROFILE LINK',
  person_email: 'EMAIL',
  job_url: 'JOB LINK',
  sent_at: 'DATE',
  followup_due: 'FOLLOW UP ON',
  message_summary: 'WHAT YOU SENT, IN A LINE',
  notes: 'NOTES',
};
type Name = keyof typeof NAME;

const Labelled = ({ text, wide, children }: { text: string; wide?: boolean; children: ReactNode }) => (
  <label className={'block min-w-0' + (wide ? ' sm:col-span-2' : '')}>
    <span className={label + ' mb-1 block'}>{text}</span>
    {children}
  </label>
);

/** Logs a new act, or changes one that is there: then only what was changed is sent. */
export function EntryForm({
  entry,
  onSave,
  onDelete,
}: {
  entry?: Entry;
  /** Throws what is wrong; the form shows it. */
  onSave: (values: EntryPatch) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [kind, setKind] = useState<Kind>(entry?.kind ?? 'linkedin_dm');
  // Until it is picked, a new row's status is the kind's usual one.
  const [picked, setPicked] = useState<Status | undefined>(entry?.status);
  const status = picked ?? defaultStatus(kind);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');

  const was = (name: Name) =>
    name === 'sent_at' ? (entry ? (entry.sent_at ? dayOf(entry.sent_at) : '') : dayOf()) : (entry?.[name] ?? '');
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const typed: Record<string, string | null> = {};
    for (const name of Object.keys(NAME) as Name[]) {
      const value = String(form.get(name) ?? '').trim();
      if (entry ? value === was(name) : !value) continue;
      typed[name] = name === 'sent_at' && value ? momentOf(value) : value || null;
    }
    // A plan has not been sent yet.
    if (!entry && NOT_DONE.includes(status)) delete typed.sent_at;
    void attempt(async () => {
      if (entry) {
        const change: EntryPatch = {
          ...typed,
          ...(kind !== entry.kind && { kind }),
          ...(status !== entry.status && { status }),
        };
        return onSave(change);
      }
      const read = NewEntry.safeParse({ kind, status, ...typed });
      if (read.success) return onSave(read.data);
      const [{ path, message }] = read.error.issues;
      const name = NAME[path[0] as Name];
      throw new Error(name ? `${name}: ${message}` : message);
    });
  };
  const box = (name: Name, more: InputHTMLAttributes<HTMLInputElement> = {}, wide = false) => (
    <Labelled text={NAME[name]} wide={wide}>
      <input name={name} defaultValue={was(name)} autoComplete="off" className={field} {...more} />
    </Labelled>
  );
  const link = { inputMode: 'url', autoCapitalize: 'none', spellCheck: false, placeholder: 'https://' } as const;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <Labelled text="KIND">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={field}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </Labelled>
      <Labelled text="STATUS">
        <select value={status} onChange={(e) => setPicked(e.target.value as Status)} className={field}>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </select>
      </Labelled>
      {box('person_name', { maxLength: 200 })}
      {box('person_role', { maxLength: 200 })}
      {box('company', { maxLength: 200 })}
      {box('job_title', { maxLength: 300 })}
      {box('person_profile_url', link)}
      {box('person_email', { type: 'email', autoCapitalize: 'none', placeholder: 'name@company.com' })}
      {box('job_url', link, true)}
      {box('sent_at', { type: 'date' })}
      {box('followup_due', { type: 'date' })}
      {box('message_summary', { maxLength: 500 }, true)}
      <Labelled text={NAME.notes} wide>
        <textarea name="notes" defaultValue={was('notes')} rows={3} maxLength={4000} className={field} />
      </Labelled>
      {error && (
        <p role="alert" className="border-l-2 border-hud-red pl-3 text-sm text-hud-red sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        {asking ? (
          <>
            <p className="basis-full text-sm text-ink sm:flex-1 sm:basis-auto">
              Delete this row? The same act can then be logged again.
            </p>
            <button type="button" autoFocus onClick={() => setAsking(false)} className={button}>
              KEEP
            </button>
            <button type="button" disabled={busy} onClick={() => void attempt(onDelete!)} className={danger}>
              DELETE
            </button>
          </>
        ) : (
          <>
            <button type="submit" disabled={busy} className={solid}>
              {busy ? 'SAVING' : entry ? 'SAVE' : 'LOG IT'}
            </button>
            {onDelete && (
              <button type="button" onClick={() => setAsking(true)} className={danger + ' ml-auto'}>
                DELETE
              </button>
            )}
          </>
        )}
      </div>
      {entry && (
        <p className="font-mono text-label text-dim sm:col-span-2">
          Logged by {entry.done_by || 'you'} on {dayOf(entry.created_at)}
          {entry.last_reply_at && `, last reply on ${dayOf(entry.last_reply_at)}`}
          {entry.tags.length > 0 && `, tags: ${entry.tags.join(', ')}`}
        </p>
      )}
    </form>
  );
}
