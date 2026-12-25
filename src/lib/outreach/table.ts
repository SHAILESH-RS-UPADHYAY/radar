// The outreach log as a table: reads what the owner already keeps (Markdown tables, CSV, TSV) and writes the export.
// Pure, shared by the import preview and the API. What it cannot place goes to the row's notes, never to nowhere.
import {
  defaultStatus,
  APPLIES,
  ENTRY_COLUMNS,
  KINDS,
  NewEntry,
  NOT_DONE,
  STATUSES,
  type Entry,
  type Kind,
  type Status,
} from './entry';

export interface LogRow {
  /** Where the row starts in the pasted text, from 1. */
  line: number;
  entry?: NewEntry;
  error?: string;
}

const COLUMNS = ENTRY_COLUMNS.split(', ');

// ---- Writing

// A spreadsheet runs a cell that begins with one of these. The ' in front is taken off again on import, and a value
// that already looks guarded gets one more, so nothing changes on the way there and back.
const RISKY = /^'*[=+\-@\t\r]/;
const unguard = (s: string) => (s[0] === "'" && RISKY.test(s) ? s.slice(1) : s);

export function toCsv(entries: Entry[]): string {
  const cell = (v: unknown) => {
    const s = Array.isArray(v) ? v.join('; ') : String(v ?? '');
    const safe = RISKY.test(s) ? "'" + s : s;
    return /[",;\t\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  };
  const rows = entries.map((e) => COLUMNS.map((c) => cell(e[c as keyof Entry])).join(','));
  return [COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}

// ---- Cells and columns

interface Rec {
  line: number;
  cells: string[];
}

function readCsv(text: string): Rec[] {
  // The separator is the one the first line uses most.
  const first = text.trimStart().split(/[\r\n]/, 1)[0];
  const sep = ['\t', ';', ','].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const out: Rec[] = [];
  let line = 1;
  let rec: Rec = { line, cells: [] };
  let cell = '';
  let started = false; // the cell holds more than spaces
  let quotes = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quotes && !started) {
      let end = text.indexOf('"', i + 1);
      while (end >= 0 && text[end + 1] === '"') end = text.indexOf('"', end + 2);
      if (end >= 0) {
        const inside = text.slice(i + 1, end);
        cell = inside.replaceAll('""', '"');
        line += inside.split('\n').length - 1;
        i = end;
        started = true;
        continue;
      }
      // A quote nobody closed is a plain character, or it would swallow the rest of the file.
      quotes = false;
    }
    if (ch === sep) {
      rec.cells.push(cell);
      cell = '';
      started = false;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      rec.cells.push(cell);
      out.push(rec);
      rec = { line: ++line, cells: [] };
      cell = '';
      started = false;
    } else {
      cell += ch;
      started ||= ch.trim() !== '';
    }
  }
  rec.cells.push(cell);
  out.push(rec);
  return out.filter((r) => r.cells.some((c) => c.trim()));
}

const pipeCells = (line: string) => {
  const s = line.trim().replace(/^\|/, '');
  const cells = s.split(/(?<!\\)\|/).map((c) => c.replaceAll('\\|', '|'));
  if (cells.length > 1 && !cells.at(-1)!.trim()) cells.pop();
  return cells;
};
const isRule = (line: string | undefined) =>
  !!line?.includes('|') && pipeCells(line).every((c) => /^:?-+:?$/.test(c.trim()));

/** Markdown signs off, links apart: "[Asha](https://...)" is the text Asha and a link. */
function clean(raw: string): { text: string; links: string[] } {
  const links: string[] = [];
  const text = unguard(raw.trim())
    .replace(/<br ?\/?>/gi, '\n')
    .replace(/\[([^[\]]*)\]\(([^()\s]*)\)/g, (_, words: string, url: string) => {
      links.push(url);
      return words === url ? '' : words;
    })
    .replace(/\*\*|~~|`/g, '')
    .replace(/(^|\s)__|__(?=\s|$)/g, '$1')
    .replace(/^\*([^*]+)\*$/, '$1')
    .trim();
  return { text: /^([-\u2013\u2014?]+|n\/?a|none|nil|tbd)$/i.test(text) ? '' : text, links };
}

type Field = keyof NewEntry | 'link' | 'role' | 'title' | 'number';
const HEADERS: [Field, RegExp][] = [
  ['number', /^(|#|no|s ?no|sr ?no|sl ?no|id|index|number|row)$/],
  ['kind', /^(kind|type|channel|platform|via|source|action|act|outreach type|medium)$/],
  [
    'person_name',
    /^(person|name|full name|contact|person name|contact name|contact person|who|recruiter|founder|hiring manager|to|recipient|people)$/,
  ],
  ['person_role', /^(designation|headline|(person|persons|contact|their) (role|title))$/],
  ['role', /^role( as found)?$/],
  ['title', /^title$/],
  ['person_profile_url', /^(person )?(profile|linkedin)( (url|link|profile|id))?$/],
  ['person_email', /^((person|contact) )?(e ?mail|mail)( (id|address))?$/],
  ['company', /^(company( name)?|organi[sz]ation|org|startup|employer|firm)$/],
  ['company_domain', /^((company )?(website|domain|site|homepage)|company (url|link))$/],
  ['company_careers_url', /^(company )?(careers?|jobs)( (page|url|link|site))?$/],
  ['job_url', /^((job|apply|application|posting|jd|position|role)( post| posting)? (link|url)|jd|(job )?posting)$/],
  ['job_title', /^(job( (title|role|name))?|position|opening|vacancy|applied for)$/],
  ['link', /^(urls?|links?)$/],
  ['status', /^(current )?(status|state|stage|result|outcome|progress)$/],
  [
    'sent_at',
    /^(date|day|when|sent|applied|submitted|(date )?(sent|applied|submitted|messaged|contacted|connected|mailed)( (on|at|date))?|last contact(ed)?)$/,
  ],
  [
    'followup_due',
    /^(follow ?ups?( (due|date|on|by|at))?|next( (step|action|date|follow ?up))?|due( date)?|reminder)$/,
  ],
  ['last_reply_at', /^(last )?(reply|replied|response|responded)( (on|at|date))?$/],
  ['message_summary', /^(message|msg|summary|message (summary|sent|text)|text|subject|pitch|content)$/],
  ['message_hash', /^message hash$/],
  ['notes', /^(notes?|remarks?|comments?|details)$/],
  ['tags', /^(tags?|labels?)$/],
  ['done_by', /^((done|sent|logged) )?by$|^(agent|account)$/],
];
const headerWords = (h: string) =>
  clean(h)
    .text.toLowerCase()
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}#]+/gu, ' ')
    .trim();

/** What each column holds; undefined for one RADAR has no place for. */
function fieldsOf(header: string[]): (Field | undefined)[] {
  const found = header.map((h) => {
    const words = headerWords(h);
    return HEADERS.find(([, re]) => re.test(words))?.[0];
  });
  // "Role" and "Title" are the person's beside a person, and the job's otherwise.
  const person = found.includes('person_name');
  const personRole = found.includes('person_role') || found.includes('role');
  return found.map((f) =>
    f === 'role'
      ? person
        ? 'person_role'
        : 'job_title'
      : f === 'title'
        ? person && !personRole && !found.includes('job_title')
          ? 'person_role'
          : 'job_title'
        : f,
  );
}

// ---- Everyday words

const oneOf = <T extends string>(list: readonly T[], s: string) => list.find((x) => x === s);

/** 'apply' and 'linkedin' are half an answer: the row's links say the rest. */
type KindWord = Kind | 'apply' | 'linkedin';
function kindOf(raw: string): KindWord | undefined {
  const s = raw.toLowerCase().trim();
  const exact = oneOf(KINDS, s.replace(/[\s-]/g, '_'));
  if (exact) return exact;
  const has = (re: RegExp) => re.test(s);
  if (has(/follow[ -]?up|reminder|nudge/)) return 'followup';
  if (has(/\bdrafts?\b/)) return 'gmail_draft';
  const talk = has(/\b(dms?|messages?|messaged?|inmails?|chat)\b/);
  if (has(/\b(yc|y ?combinator|work ?at ?a ?startup)\b/)) return talk ? 'other' : 'yc_apply';
  if (has(/\bappl(y|ied|ies|ication|ications)\b|submitted/))
    return has(/linkedin|easy apply/) ? 'linkedin_apply' : has(/career|company (web)?site/) ? 'careers_apply' : 'apply';
  if (has(/\b(whatsapp|twitter|telegram|slack|discord|phone|call|meeting)\b/)) return 'other';
  if (has(/\b(connect|connects|connected|connections?|invites?|invitations?)\b/)) return 'linkedin_connect';
  if (talk) return 'linkedin_dm';
  if (has(/\b(e-?|g)?mail(s|ed)?\b/)) return 'cold_mail';
  if (has(/\bcareers?\b|company (web)?site/)) return 'careers_apply';
  return has(/linkedin/) ? 'linkedin' : undefined;
}

// First match wins, so "not sent" is asked before "sent" and "no reply" before "reply".
const STATUS_WORDS: [Status | 'done', RegExp][] = [
  ['rejected', /reject|declin|turned down|not (accepted|selected|moving)|[\u274c\u2717\u2718]/],
  ['closed', /\bskip|\bbounced?\b|\bclosed?\b|blocked|withdr[ae]w|expired|cancel|not interested|dropped/],
  ['no_reply', /\bno[ _-]?(reply|response|answer)|ghosted|not repl|unanswered/],
  ['interview', /interview|assessment|screening|\boffer\b|call (scheduled|booked)/],
  ['drafted', /\bdraft|\bfilled\b|\u{1f4dd}/u],
  [
    'planned',
    /\b(to be|not|never|un)[ -]?((yet|been) )*(sent|appl|submitted|started|done|contacted|messaged|mailed|e-?mailed|connected|invited)/,
  ],
  // What stands first is the act, and the rest is what happens next: "Applied, response pending", "Sent, follow up later".
  [
    'applied',
    /^(already )?(applied|submitted)\b(?!.*\b(replied|responded|answered|(reply|response) (received|came|in)\b))/,
  ],
  ['sent', /^(already )?(sent|messaged|mailed|contacted|connected)\b(?!.*\b(repl|respon|answered))/],
  [
    'planned',
    /\bin progress\b|\bplan|\bto[ -]?do\b|\bto (apply|send|message|connect|mail|contact)\b|(?<!easy )\bapply\b|waiting on me|\blisted\b|pending|on hold|\bqueued?\b|\blater\b|^no$|^\[ ?\]|[\u23f3\u231b\u2b1c\u2610]/u,
  ],
  ['sent', /await|waiting/],
  ['replied', /\brepl(y|ied|ies)\b|respon(se|ded)|answered|\u{1f4ac}/u],
  ['applied', /\bapplied\b|submitted/],
  ['sent', /\bsent\b|messaged|mailed|contacted|connected|invited|accepted|delivered|\bseen\b|viewed/],
  ['done', /\bdone\b|\byes\b|^y$|^\[x\]|[\u2705\u2713\u2714\u2611]/],
];
function statusOf(raw: string): Status | 'done' | undefined {
  const s = raw.toLowerCase().trim();
  const look = (t: string) => oneOf(STATUSES, t.trim()) ?? STATUS_WORDS.find(([, re]) => re.test(t))?.[0];
  // "skipped: they ask for 5 years, I applied elsewhere" is skipped: what stands before the colon counts first.
  return look(s.split(':', 1)[0]) ?? look(s);
}
// Words the status itself says in full; anything longer is kept in the notes too.
const PLAIN_STATUS =
  /^(planned|to ?do|draft(ed)?|sent|applied|submitted|done|yes|no|y|x|replied|interview|rejected|no[ _]?(reply|response)|ghosted|closed|skipped)?$/;

// ---- Dates

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\.?';
const YEAR = "(?:,? {0,2}(\\d{4})\\b| '(\\d{2})\\b)?";
const DAY_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]{0,2}${MON}(?:-(?=\\d{4}))?${YEAR}`, 'i');
const MONTH_DAY = new RegExp(`\\b${MON} {0,2}(\\d{1,2})(?:st|nd|rd|th)?\\b${YEAR}`, 'i');
const DAY_MS = 86_400_000;

/**
 * The day a text names, and what else it says. Day before month, as in India. Without a year: the last such day that
 * has come, or for a follow-up the nearest one ("2 Jan" noted in December is next week).
 */
function dayOf(text: string, now: Date, due = false): { day: string; rest: string } | null {
  // The date line reaches 14 hours ahead of UTC: "today" typed there is not a day of next year.
  const today = now.getTime() + 14 * 3600_000;
  const real = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t : null;
  };
  const make = (found: string, d: number, m: number, year?: string) => {
    let t: Date | null = null;
    if (year) t = real(+year < 100 ? 2000 + +year : +year, m, d);
    else {
      const latest = today + (due ? 182 * DAY_MS : 0);
      for (let y = new Date(latest).getUTCFullYear(), n = 0; n < 9 && (!t || +t > latest); n++) t = real(y - n, m, d);
    }
    return t && { day: t.toISOString().slice(0, 10), rest: text.replace(found, ' ').trim() };
  };
  let m = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (m) return make(m[0], +m[3], +m[2], m[1]);
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/) ?? text.trim().match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (m) return +m[2] > 12 ? make(m[0], +m[2], +m[1], m[3]) : make(m[0], +m[1], +m[2], m[3]);
  const month = (s: string) => MONTHS.indexOf(s.toLowerCase()) + 1;
  m = text.match(DAY_MONTH);
  if (m) return make(m[0], +m[1], month(m[2]), m[3] ?? m[4]);
  m = text.match(MONTH_DAY);
  return m && make(m[0], +m[2], month(m[1]), m[3] ?? m[4]);
}

// ---- Links

const URLS = /https?:\/\/[^\s<>"|]+|\b(?:[a-z]{2,3}\.)?linkedin\.com\/[^\s<>"|]+/gi;
function takeUrls(text: string): { urls: string[]; rest: string } {
  const urls: string[] = [];
  const rest = text.replace(URLS, (u) => {
    let end = u.length;
    while (end && '),.;'.includes(u[end - 1])) end--;
    urls.push(u.slice(0, end));
    return u.slice(end);
  });
  return { urls, rest: urls.length ? rest.replace(/[<>]/g, '').trim() : text };
}
const LINKEDIN_PERSON = /linkedin\.com\/(mwlite\/)?(in|pub)\//i;
const LINKEDIN_JOB = /linkedin\.com\/jobs\//i;
const JOB_SITE =
  /workatastartup\.com\/jobs|ycombinator\.com\/companies\/[^/]+\/jobs|(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com)\/[^/]+\/./i;
const linkField = (url: string) =>
  LINKEDIN_PERSON.test(url) ? 'person_profile_url' : LINKEDIN_JOB.test(url) ? 'job_url' : null;

// ---- A row

type Draft = Partial<Record<keyof NewEntry, unknown>>;
interface Context {
  header: string[];
  /** The column names as the notes give them. */
  labels: string[];
  fields: (Field | undefined)[];
  /** The file is RADAR's own export: every cell is taken as it stands. */
  own: boolean;
  kind?: KindWord;
  status?: Status;
  now: Date;
}
const cut = (s: string, max: number, mark: string) =>
  s.length <= max ? s : s.slice(0, max - mark.length).replace(/[\uD800-\uDBFF]$/, '') + mark;

const NOBODY = NewEntry.safeParse({ kind: 'other' }).error!.issues[0].message;

function readRow({ line, cells }: Rec, ctx: Context): LogRow | null {
  const { header, labels, fields, now } = ctx;
  const d: Draft = {};
  const notes: string[] = [];
  const spare: string[] = [];
  let kind: KindWord | undefined;
  let status: Status | 'done' | undefined;
  let blankDate = false;
  let answered = false;
  let unread = false; // a status in words RADAR does not know
  const note = (label: string, value: string) => void notes.push(label ? `${label}: ${value}` : value);
  /** The first value for a field stays, another one is kept as a note. */
  const put = (field: keyof NewEntry, value: string, label: string) => {
    if (!value || d[field] === value) return;
    if (d[field] === undefined) d[field] = value;
    else note(label, value);
  };

  // A plain "Link" is the person's when the row is about a person, and the job's when it is about an application.
  const cellOf = (f: Field) => cells[fields.indexOf(f)] ?? '';
  const act = kindOf(cellOf('kind')) ?? ctx.kind;
  const applying =
    act === 'apply' ||
    APPLIES.includes(act as Kind) ||
    (!act && (fields.includes('job_title') || statusOf(cellOf('status')) === 'applied'));
  const linkIs = clean(cellOf('person_name')).text && !applying ? 'person_profile_url' : 'job_url';

  let any = false;
  cells.forEach((raw, i) => {
    const field = fields[i];
    const label = labels[i] || 'More';
    if (ctx.own) {
      const value = unguard(raw);
      if (!value.trim()) return;
      any = true;
      const name = header[i].trim() as keyof Entry;
      if (name === 'created_at' || name === 'updated_at' || name === 'id') return;
      if (name === 'kind') {
        kind = kindOf(value);
        if (!kind) note(label, value);
      } else if (name === 'status') {
        status = statusOf(value);
        if (!status) note(label, value);
      } else if (name === 'tags') d.tags = value.split(';').flatMap((t) => t.trim() || []);
      else if (name === 'notes') notes.push(value);
      else if (/_at$|_due$/.test(name) && !/^\d{4}-\d\d-\d\d/.test(value))
        d[name] = dayOf(value, now, name === 'followup_due')?.day ?? value;
      else d[name] = value;
      return;
    }

    const { text, links } = clean(raw);
    if (!text && !links.length) {
      // "Sent on" with nothing in it: not sent yet. A bare "Date" says less.
      if (field === 'sent_at' && /sent|applied|submitted|ed\b/i.test(label)) blankDate = true;
      return;
    }
    if (field === 'number' && /^[\d.()#]+$/.test(text)) return;
    any = true;

    if (field === 'notes' || field === 'message_summary') {
      const all = [text, ...links].filter(Boolean).join(' ');
      spare.push(...links, ...takeUrls(text).urls);
      if (field === 'notes') notes.push(all);
      else {
        put(field, cut(all, 500, '...'), label);
        if (all.length > 500) note(label, 'was longer, cut to 500 characters');
      }
      return;
    }
    if (field === 'status') {
      const at = dayOf(text, now);
      const words = (at?.rest ?? text)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ ]+/gu, '')
        .trim();
      status = statusOf(text);
      unread = !status;
      if (at && status === 'replied') d.last_reply_at ??= at.day;
      else if (at && (status === 'applied' || status === 'sent' || status === 'done')) d.sent_at ??= at.day;
      if (
        !status ||
        !PLAIN_STATUS.test(words) ||
        (at && !NOT_DONE.includes(status as Status) && !d.sent_at && !d.last_reply_at)
      )
        note(label, text);
      for (const u of links) note(label, u);
      return;
    }
    if (field === 'kind') {
      kind = kindOf(text);
      if (!kind) note(label, text);
      spare.push(...links);
      return;
    }
    if (field === 'sent_at' || field === 'followup_due' || field === 'last_reply_at') {
      const at = dayOf(text, now, field === 'followup_due');
      const said = statusOf(text);
      if (at) {
        if (d[field] === undefined || field !== 'sent_at') d[field] = at.day;
        else if (d[field] !== at.day) note(label, text);
        if (at.rest) note(label, text);
        if (field === 'last_reply_at') answered = true;
      } else if (field === 'sent_at') {
        if (said === 'planned' || said === 'rejected') blankDate = true;
        else if (said) status ??= said;
        if (!said || !PLAIN_STATUS.test(text.toLowerCase())) note(label, text);
      } else {
        if (field === 'last_reply_at') {
          if (
            said === 'no_reply' ||
            said === 'planned' ||
            /^(no|none|not|never|nothing|n|await\w*|waiting)\b/i.test(text)
          )
            status ??= 'no_reply';
          else answered = true;
        }
        note(label, text);
      }
      return;
    }
    if (field === 'tags') {
      d.tags = text.split(/[;,]/).flatMap((t) => t.trim().replace(/^#/, '') || []);
      return;
    }

    // What is left holds a name, a link, an address, or something RADAR has no column for.
    const { urls, rest } = takeUrls(text);
    let words = rest;
    for (const url of [...links, ...urls]) {
      if (/^mailto:/i.test(url)) {
        put('person_email', url.slice(7).split('?', 1)[0], label);
        continue;
      }
      const sure = linkField(url);
      if (sure) put(sure, url, label);
      else if (field === 'company_domain')
        put(field, url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), label);
      else if (field === 'person_profile_url' || field === 'job_url' || field === 'company_careers_url')
        put(field, url, label);
      else if (JOB_SITE.test(url) || field === 'job_title') put('job_url', url, label);
      else if (field === 'link') put(linkIs, url, label);
      else if (field === 'person_name') put('person_profile_url', url, label);
      else note(label, url);
    }
    if (field === 'person_email' || field === 'person_name' || field === 'person_profile_url') {
      const mail = words.split(/[\s<>(),;|"]+/).find((w) => /^[^@]+@[^@]+$/.test(w));
      if (mail) {
        put('person_email', mail.replace(/^mailto:/i, ''), label);
        words = words
          .replace(mail, '')
          .replace(/[<>()]/g, '')
          .trim();
      }
    }
    if (!words) return;
    if (!field || field === 'number' || field === 'person_email') note(label, words);
    else if (/^(person_profile_url|job_url|company_careers_url|link|company_domain)$/.test(field)) {
      // A link typed without https, or the words of a [link](...): "search" and "open" are not addresses.
      if (/^[^\s.]+\.\S+$/.test(words)) {
        const to = field === 'link' ? linkIs : field;
        put(to as keyof NewEntry, words, label);
      } else if (!links.length) note(label, words);
    } else put(field as keyof NewEntry, words, label);
  });
  if (!any) return null;

  for (const url of spare) {
    const field = linkField(url);
    if (field) d[field] ??= url;
  }

  // The act and how far it got. A cell's own words first, then the date column, then the heading above the table.
  if (status === 'planned' && d.sent_at && cells.some((c, i) => fields[i] === 'status' && /pending/i.test(c)))
    status = 'done';
  if (answered && (!status || ['sent', 'done', 'no_reply'].includes(status))) status = 'replied';
  const sentColumn = header.find((_, i) => fields[i] === 'sent_at') ?? '';
  if (!status && d.sent_at) status = /appl|submit/i.test(sentColumn) ? 'applied' : 'done';
  if (!status && blankDate && !ctx.own) status = 'planned';
  if (!ctx.own) status ??= ctx.status ?? (unread ? 'planned' : undefined);
  kind ??= ctx.kind;
  const url = String(d.job_url ?? '');
  const person = d.person_name || d.person_profile_url || d.person_email;
  if (!kind || kind === 'apply' || kind === 'linkedin') {
    const apply = kind === 'apply' || status === 'applied' || (!person && (url || d.job_title));
    kind = apply
      ? kind === 'linkedin' || /linkedin\.com/i.test(url)
        ? 'linkedin_apply'
        : /ycombinator\.com|workatastartup\.com/i.test(url)
          ? 'yc_apply'
          : 'careers_apply'
      : kind === 'linkedin'
        ? 'linkedin_dm'
        : d.person_email
          ? 'cold_mail'
          : d.person_profile_url
            ? 'linkedin_dm'
            : 'other';
  }
  d.kind = kind;
  if (status === 'done' || (!ctx.own && status === 'sent' && APPLIES.includes(kind))) status = defaultStatus(kind);
  d.status = status ?? defaultStatus(kind);

  const refused = {
    line,
    error: fields.some((f) => f && f !== 'number') ? NOBODY : 'No column here names a person, a company or a job.',
  };
  if (!person && !d.company && !url) return refused;

  // A value the log refuses moves to the notes, so one broken link does not cost the row.
  const check = NewEntry.safeParse(d);
  for (const { path } of check.error?.issues ?? []) {
    const field = path[0] as keyof NewEntry | undefined;
    if (!field || d[field] === undefined) continue;
    note(field.replaceAll('_', ' '), [d[field]].flat().join('; '));
    delete d[field];
  }
  if (notes.length) d.notes = cut(notes.join('\n').trim(), 4000, ' [cut at 4000 characters]');
  const done = NewEntry.safeParse(d);
  if (done.success) return { line, entry: done.data };
  // The value that moved to the notes was the only one that named somebody.
  return done.error.issues.some((i) => i.path.length) ? { line, error: done.error.issues[0].message } : refused;
}

// ---- The document

export function parseLog(text: string, now = new Date()): { rows: LogRow[]; columns: string[] } {
  // Postgres takes no NUL character, and a spreadsheet's file may begin with a byte order mark.
  const doc = text.replace(/^\uFEFF/, '').replaceAll('\0', '');
  const rows: LogRow[] = [];
  const columns = new Set<string>();
  const add = (row: LogRow | null) => void (row && rows.push(row));
  const open = (header: string[], more: Partial<Context> = {}): Context => {
    const labels = header.map((h) => clean(h).text.replace(/:$/, ''));
    for (const l of labels) if (l) columns.add(l);
    return { header, labels, fields: fieldsOf(header), own: false, now, ...more };
  };

  const lines = doc.split(/\r\n|\n|\r/);
  const hasTable = lines.some((l, i) => i > 0 && lines[i - 1].includes('|') && isRule(l));
  // A table inside a quoted cell does not make a CSV file a Markdown one: its first line names columns, commas between.
  const records = readCsv(doc);
  const head = records[0]?.cells ?? [];
  const names = head.map((h) => h.trim());
  const own = names.includes('kind') && names.every((h) => COLUMNS.includes(h));
  if (!hasTable || own || (head.length > 1 && fieldsOf(head).every(Boolean))) {
    if (!records.length) return { rows, columns: [] };
    const ctx = open(head, { own });
    if (!ctx.fields.some((f) => f && f !== 'number'))
      rows.push({ line: records[0].line, error: 'The first line does not name the columns.' });
    for (const r of records.slice(1)) add(readRow(r, ctx));
    return { rows, columns: [...columns] };
  }

  // What the headings above a table say, by level: "### 24 Dec" under "## LinkedIn DMs" is still about messages.
  const heads: { kind?: KindWord; status?: Status }[] = [];
  let table: Context | null = null;
  let inside = false;
  lines.forEach((l, i) => {
    const s = l.trim();
    if (isRule(l) && i > 0 && lines[i - 1].includes('|')) return;
    if (s.includes('|') && isRule(lines[i + 1])) {
      const above = heads.toReversed();
      table = open(pipeCells(l), {
        kind: above.find((h) => h?.kind)?.kind,
        status: above.find((h) => h?.status)?.status,
      });
      inside = true;
      return;
    }
    // A blank line may split a table in two: a line that begins with a pipe is still one of its rows.
    if (s.includes('|') && (inside || s[0] === '|')) {
      if (table) add(readRow({ line: i + 1, cells: pipeCells(l) }, table));
      else rows.push({ line: i + 1, error: 'A row above the first line of column names.' });
      return;
    }
    inside = false;
    if (!s) return;
    const level = s.match(/^#{1,6}(?= )/)?.[0].length ?? 7;
    // A short line without # counts as a heading only when it names a kind.
    const kind = s.length <= 80 ? kindOf(s.replace(/[#*_:]/g, ' ')) : undefined;
    if (level === 7 && !kind) return;
    const said = statusOf(s.replace(/[#*]/g, ' '));
    heads.length = level;
    heads[level] = { kind, status: said && NOT_DONE.includes(said as Status) ? (said as Status) : undefined };
    if (level < 7) table = null;
  });
  return { rows, columns: [...columns] };
}
