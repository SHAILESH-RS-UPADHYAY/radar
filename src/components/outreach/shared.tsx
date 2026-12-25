// What the parts of the Outreach page share: how a row is called, its days, and the look of its boxes and buttons.
import type { Entry, EntryPatch, NewEntry, Status } from '@/lib/outreach/entry';

export interface Counts {
  today: number;
  week: number;
  total: number;
}
export interface Stats extends Counts {
  byKind: Record<'dm' | 'mail' | 'linkedin_apply' | 'yc_apply' | 'careers_apply', Counts>;
  replies: number;
  due: number;
}
export interface Page {
  ready: boolean;
  entries: Entry[];
  total: number;
  stats?: Stats;
}
/** Asks RADAR's own API and gives the answer's JSON; throws what went wrong as a sentence. */
export type Ask = <T>(path: string, method?: string, body?: object) => Promise<T>;
export type Patch = (id: string, change: EntryPatch) => Promise<Entry>;

export const label = 'font-mono text-label tracking-label text-dim';
// 16 px on a phone: with less, iOS zooms the page when the box is touched.
export const field =
  'min-h-11 w-full min-w-0 border border-phosphor/25 bg-black px-3 py-2 font-mono text-base text-phosphor placeholder:text-dim focus:border-phosphor md:min-h-10 md:text-sm';
const press =
  'inline-flex min-h-11 items-center justify-center font-mono text-label font-bold tracking-label md:min-h-9 ';
export const button =
  press + 'border border-phosphor/30 px-3 text-phosphor transition-colors hover:bg-phosphor/10 disabled:opacity-40';
export const solid = press + 'bg-phosphor px-4 text-black transition-colors hover:bg-phosphor-hi disabled:opacity-40';
export const danger =
  press + 'border border-hud-red/60 px-3 text-hud-red transition-colors hover:bg-hud-red/10 disabled:opacity-40';

export const statusLabel = (s: Status) => s.replace('_', ' ').toUpperCase();
/** Who a row is about: a person, or else the company, the job, the address. */
export const whoOf = (e: NewEntry | Entry) =>
  e.person_name || e.company || e.job_title || e.person_email || e.person_profile_url || e.job_url || 'No name';
/** The rest of it in one line. */
export const aboutOf = (e: NewEntry | Entry) =>
  [e.person_name && e.company, whoOf(e) !== e.job_title && e.job_title, e.person_role].filter(Boolean).join(' · ');

/** A day as 2026-12-25, where the reader is. */
export const dayOf = (d: Date | string = new Date()) =>
  typeof d === 'string' && d.length === 10 ? d : new Date(d).toLocaleDateString('en-CA');
export const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
export const daysLate = (due: string) => Math.round((Date.parse(dayOf()) - Date.parse(due)) / 86_400_000);
export const showDay = (d: string) =>
  new Date(dayOf(d) + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** A picked day as a moment: now for today, else its noon, which is that same day almost everywhere. */
export const momentOf = (day: string) => (day === dayOf() ? new Date() : new Date(day + 'T12:00')).toISOString();
