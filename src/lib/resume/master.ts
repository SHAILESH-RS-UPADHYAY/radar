// The master resume: the user's resume as data, word for word (user_profiles.master_resume, migration 024).
// OVERCLOCK never lets a model write the resume. The model returns a plan (what goes first, and a few words to say
// in the posting's terms) and applyPlan carries it out with a fact check, so every entry, fact, number and line of
// the original stays, and the page keeps its look.

import type { TailoredResume } from '@/lib/ai/tailor';
import { extractSkills, skillMentions } from '@/lib/scraper/utils';

/** Bold runs are stored as **markers**; everything that reads the resume as text drops them. */
export const plain = (s: string) => s.replace(/\*\*/g, '');

/** Lowercase words and numbers only, so punctuation, dashes and PDF line breaks never decide a comparison. */
const norm = (s: string) =>
  plain(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}%+#]+/gu, ' ')
    .trim();

/** Plain-text rendering, used for scoring, the ATS check and the AI prompts. */
export function resumeToText(r: TailoredResume): string {
  const lines: string[] = [r.name, r.headline, r.contact.join(' | '), '', r.summary];
  if (r.skills.length) lines.push('', 'SKILLS', ...r.skills.map((g) => g.group + ': ' + g.items.join(', ')));
  if (r.experience.length) {
    lines.push('', 'EXPERIENCE');
    for (const e of r.experience)
      lines.push(
        [e.title, e.company, e.location, e.dates].filter(Boolean).join(' | '),
        ...e.bullets.map((b) => '- ' + b),
      );
  }
  if (r.projects.length) {
    lines.push('', 'PROJECTS');
    for (const p of r.projects)
      lines.push([p.name, p.stack, p.link].filter(Boolean).join(' | '), ...p.bullets.map((b) => '- ' + b));
  }
  if (r.education.length) {
    lines.push('', 'EDUCATION');
    for (const e of r.education) lines.push([e.degree, e.school, e.dates, e.details].filter(Boolean).join(' | '));
  }
  for (const x of r.extras)
    if (x.items.length) lines.push('', x.heading.toUpperCase(), ...x.items.map((i) => '- ' + i));
  return plain(lines.join('\n').trim());
}

/** The parts of the master the resume text does not contain word for word. Empty: the master is the resume. */
export function unmatched(master: TailoredResume, text: string): string[] {
  const hay = ' ' + norm(text.replace(/-\n/g, '')) + ' ';
  return [
    master.summary,
    ...master.skills.flatMap((g) => g.items),
    ...master.experience.flatMap((e) => e.bullets),
    ...master.projects.flatMap((p) => p.bullets),
  ].filter((part) => norm(part) && !hay.includes(' ' + norm(part) + ' '));
}

/** The resume as numbered parts, the only thing a plan can point at: H, S, K1, E1.2, P3.1. */
export function numbered(r: TailoredResume): string {
  const out = ['H: ' + r.headline, 'S: ' + r.summary, ''];
  r.skills.forEach((g, i) => out.push(`K${i + 1} ${g.group}: ${g.items.join(' | ')}`));
  r.experience.forEach((e, i) => {
    out.push('', `E${i + 1} ${[e.title, e.company, e.dates].filter(Boolean).join(', ')}`);
    e.bullets.forEach((b, j) => out.push(`E${i + 1}.${j + 1}: ${b}`));
  });
  r.projects.forEach((p, i) => {
    out.push('', `P${i + 1} ${p.name}${p.stack ? ' (' + p.stack + ')' : ''}`);
    p.bullets.forEach((b, j) => out.push(`P${i + 1}.${j + 1}: ${b}`));
  });
  for (const e of r.education) out.push('', 'EDUCATION: ' + [e.degree, e.school, e.dates].filter(Boolean).join(', '));
  return out.join('\n');
}

export interface Plan {
  project_order: number[];
  bullet_order: { entry: string; order: number[] }[];
  skill_order: { group: string; items: string[] }[];
  swaps: { id: string; from: string; to: string }[];
}

/** A word swap that went in: the sentence after it, with what it replaced. */
export interface Edit {
  where: string;
  from: string;
  to: string;
  text: string;
  /** Where `to` starts in `text`. */
  at: number;
}

/** A suggestion the fact check turned down, and why. */
export interface Skip {
  where: string;
  from: string;
  to: string;
  why: string;
}

export interface PlanContext {
  /** The posting's title, skills and description: every new word in a swap must come from here. */
  posting: string;
  company: string;
  /** Skills confirmed in Preferences, which count as shown alongside the resume's own. */
  skills: string[];
  /** Whether a part still takes no more lines after a change (the page is full). Left out in tests. */
  fits?: (id: string, before: string, after: string) => boolean;
}

// Words that carry no claim, free to add or drop in a swap.
const STOP = new Set(
  'a an and as at by for from in into of on or the to with via over per its it their our your that which who'.split(
    ' ',
  ),
);
// "APIs" and "API" are one term.
const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const terms = (s: string) =>
  new Set(
    norm(s)
      .split(' ')
      .filter((w) => w && !STOP.has(w))
      .map(stem),
  );
/** The words without plural s, in order: "LLMs" and "LLM" read the same. */
const stems = (s: string) => norm(s).split(' ').filter(Boolean).map(stem).join(' ');
const numbers = (s: string): string[] => plain(s).match(/\d+(?:[.,]\d+)*/g) ?? [];
const isPermutation = (order: number[], n: number) =>
  order.length === n && new Set(order).size === n && order.every((i) => Number.isInteger(i) && i >= 1 && i <= n);
const lead = (s: string) => plain(s).split(' ').slice(0, 6).join(' ') + '…';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A skill as the text names it ("kubernetes" → "Kubernetes", "ai agents" → "agentic"). */
const saidAs = (skill: string, text: string) => skillMentions(text).find((m) => m.skill === skill)?.said ?? skill;
/** Whether the text has these words, as whole words. */
const wordIn = (words: string, text: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(words)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);

/**
 * Only the words a swap changes. A model quotes a few words around them ("Built AgentHub" → "Developed AgentHub"),
 * often without the ** of bold text it did not mean to touch. Kept whole when the changed words are not in the line
 * exactly once.
 */
function core(from: string, to: string, text: string): [string, string] {
  const a = from.split(/\s+/);
  const b = to.split(/\s+/);
  let i = 0;
  while (i < a.length - 1 && i < b.length - 1 && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - 1 - i && j < b.length - 1 - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const f = a.slice(i, a.length - j).join(' ');
  return text.split(f).length === 2 ? [f, b.slice(i, b.length - j).join(' ')] : [from, to];
}

/** The clause around text[at, end): between , ; : ( ) and full stops, not the ones inside 1.2s or 2,500. */
function clause(text: string, at: number, end: number) {
  let s = 0;
  for (const m of text.matchAll(/[;:()]|[.,](?!\d)/g)) {
    if (m.index < at) s = m.index + 1;
    else if (m.index >= end) return text.slice(s, m.index);
  }
  return text.slice(s);
}

type Entry = TailoredResume['experience'][number] | TailoredResume['projects'][number];
const label = (e: Entry) => ('title' in e ? `${e.title}${e.company ? ' at ' + e.company : ''}` : e.name);

/** The part a plan id points at, readable and writable, or null when there is no such part. */
function locate(r: TailoredResume, raw: string) {
  const id = raw.toUpperCase().replace(/\s/g, '');
  if (id === 'H') return { id, where: 'Headline', get: () => r.headline, set: (v: string) => (r.headline = v) };
  if (id === 'S') return { id, where: 'Summary', get: () => r.summary, set: (v: string) => (r.summary = v) };
  const m = /^([EP])(\d+)\.(\d+)$/.exec(id);
  const entry: Entry | undefined = m ? (m[1] === 'E' ? r.experience : r.projects)[+m[2] - 1] : undefined;
  const j = m ? +m[3] - 1 : -1;
  if (!entry || j < 0 || j >= entry.bullets.length) return null;
  return {
    id,
    where: `${label(entry)}, bullet ${j + 1}`,
    get: () => entry.bullets[j],
    set: (v: string) => (entry.bullets[j] = v),
  };
}

/**
 * Carry out a model's plan on the master and return the tailored resume with a record of what changed and what was
 * turned down. A swap goes in only when its words are in that line and outside bold text and any clause with a
 * number, it adds no number, no skill the resume does not show and no company, drops no tool, brings in one of the
 * posting's skills in the posting's own words, uses no word the posting lacks, and the line count stays (ctx.fits).
 * Orders must name every item once. Nothing is ever dropped: skills a plan leaves out keep their place at the end.
 */
export function applyPlan(master: TailoredResume, plan: Plan, ctx: PlanContext) {
  const r: TailoredResume = structuredClone(master);
  const edits: Edit[] = [];
  const skipped: Skip[] = [];
  const moves: string[] = [];
  const known = new Set([...extractSkills(resumeToText(master)), ...ctx.skills].map((s) => s.toLowerCase()));
  const said = terms(ctx.posting);
  const company = norm(ctx.company);

  for (const s of plan.swaps) {
    if (!s.from?.trim() || !s.to?.trim() || s.from.trim() === s.to.trim()) continue;
    const part = locate(r, s.id || '');
    if (!part) {
      skipped.push({ where: s.id || '?', from: s.from.trim(), to: s.to.trim(), why: 'there is no such line' });
      continue;
    }
    const text = part.get();
    const [from, to] = core(s.from.trim(), s.to.trim(), text);
    const at = text.indexOf(from);
    const after = text.replace(from, () => to);
    // The line before and after, compared whole: trimmed words can be half a skill ("REST services" → "REST APIs").
    const was = extractSkills(text);
    const now = extractSkills(after);
    const unknown = now.find((k) => !was.includes(k) && !known.has(k.toLowerCase()));
    const dropped = was.find((k) => !now.includes(k));
    const fresh = [...terms(after)].filter((w) => !terms(text).has(w));
    // What a swap is for: a skill in the words the posting uses, new to this line.
    const brings = skillMentions(after).some(
      (m) => wordIn(m.said, ctx.posting) && !` ${stems(text)} `.includes(` ${stems(m.said)} `),
    );
    const bold = [...text.matchAll(/\*\*.+?\*\*/g)].some(
      (m) => m.index < at + from.length && at < m.index + m[0].length,
    );
    const why =
      at < 0
        ? plain(text).includes(plain(from))
          ? 'it would change bold text'
          : 'those words are not in that line'
        : bold || /\*/.test(from + to)
          ? 'it would change bold text'
          : numbers(after).some((n) => !numbers(text).includes(n))
            ? 'it adds a number'
            : numbers(clause(text, at, at + from.length)).length
              ? 'it would change the words around a number'
              : unknown
                ? `your resume does not show ${saidAs(unknown, after)}`
                : dropped
                  ? `it drops ${saidAs(dropped, text)}`
                  : company && norm(after).includes(company) && !norm(text).includes(company)
                    ? 'it names the company'
                    : !brings
                      ? 'it brings in none of the posting’s skills'
                      : fresh.some((w) => !said.has(w))
                        ? `the posting does not say "${fresh.find((w) => !said.has(w))}"`
                        : ctx.fits && !ctx.fits(part.id, text, after)
                          ? 'it would add a line to a full page'
                          : '';
    if (why) {
      skipped.push({ where: part.where, from, to, why });
      continue;
    }
    part.set(after);
    edits.push({ where: part.where, from, to, text: after, at });
  }

  for (const b of plan.bullet_order) {
    const m = /^([EP])(\d+)$/.exec((b.entry || '').toUpperCase().replace(/\s/g, ''));
    const entry: Entry | undefined = m ? (m[1] === 'E' ? r.experience : r.projects)[+m[2] - 1] : undefined;
    if (!entry || !isPermutation(b.order, entry.bullets.length) || b.order.every((v, i) => v === i + 1)) continue;
    const bullets = entry.bullets;
    entry.bullets = b.order.map((i) => bullets[i - 1]);
    moves.push(`${label(entry)}: "${lead(entry.bullets[0])}" now comes first`);
  }

  const order = plan.project_order;
  if (isPermutation(order, r.projects.length) && order.some((v, i) => v !== i + 1)) {
    const projects = r.projects;
    r.projects = order.map((i) => projects[i - 1]);
    moves.push('Projects in this order: ' + r.projects.map((p) => p.name).join(', '));
  }

  // Skills a plan may add: named in the summary, a bullet, a project's stack or the education, but missing from the
  // skill groups.
  const body = plain(
    [
      master.summary,
      ...master.experience.flatMap((e) => e.bullets),
      ...master.projects.flatMap((p) => [p.stack, ...p.bullets]),
      ...master.education.flatMap((e) => [e.degree, e.details]),
    ].join('\n'),
  );
  const listed = (item: string) => r.skills.some((g) => g.items.some((x) => x.toLowerCase() === item.toLowerCase()));
  for (const s of plan.skill_order) {
    // "K2", "K2 Backend and Full-Stack" or "Backend and Full-Stack".
    const name = (s.group || '').trim();
    const k = /^K(\d+)\b/i.exec(name);
    const gi = k ? +k[1] - 1 : r.skills.findIndex((g) => g.group.toLowerCase() === name.toLowerCase());
    if (!r.skills[gi]) continue;
    const g = r.skills[gi];
    const rest = [...g.items];
    const first: string[] = [];
    const added: string[] = [];
    for (const raw of s.items || []) {
      const item = raw.trim();
      const i = rest.findIndex((x) => x.toLowerCase() === item.toLowerCase());
      if (i >= 0) first.push(rest.splice(i, 1)[0]);
      else if (!item || listed(item)) continue;
      else if (wordIn(item, body)) {
        first.push(item);
        added.push(item);
      } else skipped.push({ where: 'Skills · ' + g.group, from: '', to: item, why: 'it is not on your resume' });
    }
    let items = [...first, ...rest];
    const fits = (next: string[]) => !ctx.fits || ctx.fits('K' + (gi + 1), g.items.join(', '), next.join(', '));
    if (!fits(items)) {
      items = items.filter((x) => !added.includes(x));
      added.length = 0;
      if (!fits(items)) continue;
    }
    if (items.join('\n') === g.items.join('\n')) continue;
    const ahead = items.filter((x, i) => !added.includes(x) && g.items.indexOf(x) > i).slice(0, 3);
    moves.push(
      `Skills · ${g.group}: ` +
        [
          ahead.length ? ahead.join(', ') + ' moved up' : '',
          added.length ? 'added ' + added.join(', ') + ' (already in your resume)' : '',
        ]
          .filter(Boolean)
          .join('; '),
    );
    g.items = items;
  }

  const changes = [...edits.map((e) => `${e.where}: "${e.from}" → "${e.to}"`), ...moves];
  return { resume: r, edits, moves, skipped, changes };
}
