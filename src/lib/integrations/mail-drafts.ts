// Interview mail → a reply DRAFT in your Gmail and a TENTATIVE hold on your calendar (flag mail_drafts, migration
// 043, and only after you pressed CONNECT DRAFTS so Google granted gmail.compose and calendar.events). RADAR never
// sends mail and never invites anyone: the draft waits in Gmail's Drafts, the event has no guests and sends no
// updates. Each mail is handled once (ops_events external_id "draft:<id>" / "hold:<id>").
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { WRITE_SCOPES, type GmailMessage } from './gmail';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Whether this inbox's grant holds both write scopes. */
export const canWrite = (scopes: string[] | null | undefined) => WRITE_SCOPES.every((s) => scopes?.includes(s));

/**
 * The first date and time a mail names, as a local "YYYY-MM-DDTHH:MM:00", or null. Reads "23 Dec 2026 at 3:30 PM",
 * "December 23, 2026, 15:00", "2026-12-23 15:00" and "23/12/2026 3 pm" (day first). Without a year, the next such
 * date after `now`. Pure.
 */
export function meetingTime(text: string, now: Date): string | null {
  const t = text.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
  const time = '(?:\\s*(?:at|,)\\s*|\\s+)(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?';
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const forms: [RegExp, (m: RegExpMatchArray) => [number, number, number | null, string, string?, string?]][] = [
    [new RegExp(`(\\d{4})-(\\d{2})-(\\d{2})${time}`), (m) => [+m[3], +m[2], +m[1], m[4], m[5], m[6]]],
    [
      new RegExp(`\\b(\\d{1,2})\\s+${mon},?\\s*(\\d{4})?${time}`),
      (m) => [+m[1], MONTHS.indexOf(m[2]) + 1, m[3] ? +m[3] : null, m[4], m[5], m[6]],
    ],
    [
      new RegExp(`\\b${mon}\\s+(\\d{1,2}),?\\s*(\\d{4})?${time}`),
      (m) => [+m[2], MONTHS.indexOf(m[1]) + 1, m[3] ? +m[3] : null, m[4], m[5], m[6]],
    ],
    [new RegExp(`\\b(\\d{1,2})/(\\d{1,2})/(\\d{4})${time}`), (m) => [+m[1], +m[2], +m[3], m[4], m[5], m[6]]],
  ];
  for (const [re, read] of forms) {
    const m = t.match(re);
    if (!m) continue;
    const [day, month, year, h, min, ap] = read(m);
    let hour = +h;
    // A bare number with no am/pm and no minutes ("on 23 Dec 2026, 3") is not a time.
    if (!ap && min === undefined) continue;
    if (ap?.startsWith('p') && hour < 12) hour += 12;
    if (ap?.startsWith('a') && hour === 12) hour = 0;
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23) continue;
    let y = year ?? now.getUTCFullYear();
    if (
      year == null &&
      Date.UTC(y, month - 1, day) < Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    )
      y++;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${y}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(+(min || 0))}:00`;
  }
  return null;
}

const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const header = (msg: GmailMessage, name: string) =>
  msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

/** The draft reply: plain words, in the mail's thread, addressed to its sender. Pure. */
export function replyDraft(msg: GmailMessage, name: string): string {
  const subject = header(msg, 'subject');
  const id = header(msg, 'message-id');
  const lines = [
    `To: ${header(msg, 'reply-to') || header(msg, 'from')}`,
    `Subject: ${/^re:/i.test(subject) ? subject : 'Re: ' + subject}`,
    ...(id ? [`In-Reply-To: ${id}`, `References: ${[header(msg, 'references'), id].filter(Boolean).join(' ')}`] : []),
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    'Hi,',
    '',
    'Thank you for the update. I would be glad to take the next step. Please let me know the time that works, or',
    'confirm the one you mentioned, and I will be there.',
    '',
    'Regards,',
    name || '',
  ];
  return lines.join('\r\n');
}

async function google(url: string, token: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Google ${res.status} on ${new URL(url).pathname}`);
  return (await res.json()) as { id?: string };
}

/** A draft in Gmail's Drafts, in the mail's thread. Never sent. */
export const createDraft = (token: string, msg: GmailMessage, name: string) =>
  google('https://gmail.googleapis.com/gmail/v1/users/me/drafts', token, {
    message: { raw: b64url(replyDraft(msg, name)), ...(msg.threadId ? { threadId: msg.threadId } : {}) },
  });

/** A one-hour tentative event with no guests; sendUpdates=none, so nobody is told. */
export const createHold = (token: string, at: string, title: string, note: string, timeZone: string) => {
  const end = new Date(Date.parse(at + 'Z') + 3_600_000).toISOString().slice(0, 19);
  return google('https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none', token, {
    summary: title,
    description: note,
    status: 'tentative',
    transparency: 'opaque',
    start: { dateTime: at, timeZone },
    end: { dateTime: end, timeZone },
  });
};

/** For one interview mail: a reply draft, and a calendar hold when it names a time. Errors are logged, never thrown. */
export async function draftForInterview(
  supabase: SupabaseClient,
  userId: string,
  token: string,
  msg: GmailMessage,
  mail: { subject: string; body: string; company: string | null; matchId: string; at: string },
  scopes: string[] | null,
  now = new Date(),
) {
  if (!canWrite(scopes) || !(await flagFor(supabase, userId, 'mail_drafts'))) return { draft: false, hold: false };
  const once = async (key: string, kind: string, summary: string) => {
    const { data, error } = await supabase
      .from('ops_events')
      .upsert(
        {
          user_id: userId,
          match_id: mail.matchId,
          source: 'radar',
          kind,
          summary,
          external_id: key,
          occurred_at: mail.at,
        },
        { onConflict: 'user_id,external_id', ignoreDuplicates: true },
      )
      .select('id');
    return !error && !!data?.length;
  };
  // The marker goes in first so two syncs at once never make two drafts; a Google failure takes it out again, so
  // the next sync tries that mail once more and the timeline never claims a draft that is not there.
  const undo = async (key: string, e: unknown) => {
    console.error('[MAIL DRAFTS]', userId, (e as Error).message);
    await supabase.from('ops_events').delete().eq('user_id', userId).eq('external_id', key);
    return false;
  };
  const out = { draft: false, hold: false };
  try {
    const { data: p } = await supabase.from('user_profiles').select('full_name').eq('id', userId).maybeSingle();
    if (
      await once('draft:' + msg.id, 'reply_draft', `Reply drafted in Gmail (not sent): ${mail.subject.slice(0, 140)}`)
    ) {
      out.draft = await createDraft(token, msg, p?.full_name || '').then(
        () => true,
        (e) => undo('draft:' + msg.id, e),
      );
    }
    const at = meetingTime(`${mail.subject}\n${mail.body}`, now);
    if (
      at &&
      (await once(
        'hold:' + msg.id,
        'calendar_hold',
        `Tentative hold on your calendar for ${at.replace('T', ' ').slice(0, 16)}`,
      ))
    ) {
      out.hold = await createHold(
        token,
        at,
        `Interview${mail.company ? ' · ' + mail.company : ''} (tentative)`,
        `Read from the mail "${mail.subject}". Check the time and time zone in the mail before you rely on it.`,
        process.env.RADAR_TIME_ZONE || 'Asia/Kolkata',
      ).then(
        () => true,
        (e) => undo('hold:' + msg.id, e),
      );
    }
  } catch (e) {
    if (!isSchemaMissing(e as { code?: string })) console.error('[MAIL DRAFTS]', userId, (e as Error).message);
  }
  return out;
}
