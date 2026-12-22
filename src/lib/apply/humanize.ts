// ============================
// RADAR — HUMANIZE: answers that read like you typed them
// ============================
// Every answer the AI drafts for a form goes through a loop before it reaches the form:
//   1. validate  RADAR's own checks plus a strict reviewer (the model you enabled, with fresh eyes: it sees only the
//                questions and the answers) hunt for anything machine-written: stock words, rule-of-three lists,
//                even rhythm, summary closers, dashes, formatting
//   2. fix       only the flagged answers are rewritten, from the reviewer's exact notes, keeping every fact
//   3. repeat    until the validator finds nothing (at most MAX_ROUNDS, within the time budget)
// Last, formatting tells (dashes, "!", lists, emojis) are scrubbed so none of them can ever reach the form.

import { z } from 'zod';
import { completeJson, Prose, unfence } from '@/lib/ai/tailor';

/** Words and phrases that give a text away as AI-written. Also the draft prompt's "never write" list. */
export const STOCK_PHRASES = [
  'thrilled',
  'passion',
  'delve',
  'tapestry',
  'testament',
  'unwavering',
  'leverage',
  'synergy',
  'cutting-edge',
  'seamless',
  'spearhead',
  'pivotal',
  'realm',
  'holistic',
  'embark',
  'journey',
  'elevate',
  'empower',
  'game-changer',
  'meticulous',
  'harness',
  'paramount',
  'furthermore',
  'moreover',
  'additionally',
  'in conclusion',
  'resonate',
  'showcase',
  'honed',
  'invaluable',
  'underscore',
  'ever-evolving',
  'fast-paced',
  'excited to',
  'eager to',
  'aligns perfectly',
  'perfect fit',
  'great fit',
  'deeply',
  'truly',
  'commitment to',
  'deep appreciation',
  'at the intersection of',
];
// A single word matches its usual forms (leverage → leveraged, leveraging; passion → passionate), never another
// word that starts the same (elevate does not catch "elevator"). A phrase matches as written.
const FORMS = '(?:e|es|ed|d|s|ing|ly|ate|ately)?';
const stem = (p: string) => (p.includes(' ') ? p : p.replace(/e$/, '') + FORMS).replace(/-/g, '[- ]?');
const STOCK = new RegExp(`\\b(${STOCK_PHRASES.map(stem).join('|')})\\b`, 'gi');

const TELLS: [RegExp, string][] = [
  [/[—–]/, 'a dash (— or –)'],
  [/!/, 'an exclamation mark'],
  [/\p{Extended_Pictographic}/u, 'an emoji'],
  [/^[ \t]*([-*•]|\d+[.)])\s/m, 'list formatting'],
  [/\*\*|__|^#+\s/m, 'markdown'],
  [/;/, 'a semicolon'],
  [/\bpassionate\b|\bled the development\b/i, 'banned wording ("passionate", "led the development")'],
  [
    /\b(twice as|faster than|like a|as if)\b[^.]{0,60}\b(blink|resentment|heartbeat|magic|rocket)/i,
    'a joke or metaphor: plain facts only',
  ],
  [/\bnot (just|merely) [^.]{1,40}\bbut\b|\bit'?s not [^.,]{1,40}, it'?s\b/i, 'a not-X-but-Y contrast'],
  [/\bnot only\b[^.]*\bbut also\b/i, '"not only … but also"'],
  [/^\s*(as an?\b|i am writing|i'?m writing|with (over|more than) \d+)/i, 'a stock opening'],
  [/^\s*(you('re| are)\b|your (team|company|mission|work|product)\b)/i, 'opens by addressing the company'],
  [/thank you for (considering|your consideration)|i look forward to/i, 'a stock closing'],
  [/\b(taught|teaching|teaches) me\b/i, 'a lesson tacked on ("taught me")'],
  [/\bthe (hard|tricky|tough|real|interesting|fun) part (was|is)\b/i, 'a staged run-up ("the hard part was")'],
  [
    /\b(coffee|caffeine|pizza|stack ?overflow|works on my machine|sleepless|sleep-deprived|(too little|no) sleep)\b/i,
    'a stock developer joke (coffee, sleep, Stack Overflow): build the dry line on a fact from the materials, or cut it',
  ],
  // Weak models dress a fact up as an anecdote ("my chatbot once got so good…", "I saw how slow it is…").
  [
    /\b(once (got|had|was|spent|tried|asked|told|made|broke|crashed|took|went)|I once|I saw how|I remember|one time|true story)\b|(^|[.?]\s+)once (my|our|a|an|the)\b/i,
    'a story ("once got…", "I saw how…"): the materials state facts, not this, so keep to what they say',
  ],
  // A joke that your own work breaks: "unlike my code which usually decides to crash the moment I look away" (Magentic).
  [
    /\bmy (own )?(code|bugs?|tests?|builds?|laptop|scripts?|apps?)\b[^.]*\b(crash|crashes|break|breaks|fails?|explodes?|dies)\b/i,
    'a joke that your own work fails: it is invented and it sells you short, so build the line on a real result',
  ],
  // Local colour the materials never give: "my remote debugging sessions have occasionally confused local stray
  // dogs" went into Sibill's "why you" essay (2026-12-09).
  [
    /\b(stray|dogs?|cats?|cows?|monkeys?|pets?|neighbou?rs?|roommates?|flatmates?|mom|mum|mother|dad|father|parents|grandma|grandmother|chai|monsoon|power (cuts?|outages?))\b|\b(have|has) (occasionally|sometimes|often|been known to)\b/i,
    'a detail or habit the materials never state (animals, family, neighbours, chai, weather, "have occasionally…"): build the dry line on a fact they give, or cut it',
  ],
];

/** An answer whose first word is the company's name ("Kaizen replaces…" for Kaizenlabs) describes them, not you. */
const opensOnCompany = (text: string, company: string) => {
  const first = (text.trim().match(/^[\p{L}\p{N}]+/u)?.[0] || '').toLowerCase();
  return (
    first.length >= 3 &&
    company
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '')
      .startsWith(first)
  );
};

/** Everything in one answer that reads machine-written, by RADAR's own rules. Pure, for tests. */
export function aiTells(text: string, company?: string): string[] {
  const found = TELLS.filter(([re]) => re.test(text)).map(([, what]) => what);
  if (company && opensOnCompany(text, company)) found.push('opens by describing the company: start from your side');
  for (const m of new Set((text.match(STOCK) || []).map((w) => w.toLowerCase()))) found.push(`stock wording "${m}"`);
  // People write short and long sentences; a machine keeps them even.
  const lengths = text
    .split(/(?<=[.?])\s+/)
    .map((s) => s.split(/\s+/).length)
    .filter((n) => n > 2);
  if (lengths.length >= 3) {
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const sd = Math.sqrt(lengths.reduce((a, n) => a + (n - mean) ** 2, 0) / lengths.length);
    if (sd / mean < 0.2) found.push('every sentence about the same length');
  }
  return found;
}

/** Formatting tells removed outright; the words are the loop's job. Pure, for tests. */
export function scrub(text: string): string {
  return text
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1-$2')
    .replace(/(?<!\s)\s*[—–]\s*/g, ', ')
    .replace(/!+/g, '.')
    .replace(/\p{Extended_Pictographic}️?/gu, '')
    .replace(/\*\*|__/g, '')
    .replace(/^[ \t]*([-*•]|\d+[.)])\s+/gm, '')
    .replace(/;\s+(\w)/g, (_, c: string) => '. ' + c.toUpperCase())
    .replace(/(?<!\s)\s+([,.])/g, '$1')
    .replace(/([,.])\1+/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const VALIDATOR = `You review answers a candidate is about to submit on a job application, and you are strict: your job is to catch anything that would make a recruiter think an AI wrote it, and anything the candidate's materials do not back up.

Look for: stock or inflated wording, generic praise of the company, rule-of-three lists, sentences that all have the same shape or length, hedging, a neat summary line or a lesson ("taught me") at the end, an opening that describes the company instead of the candidate, over-polished or formal tone, phrases no one types into a form, buzzwords, dashes, exclamation marks, lists, markdown.

Check every claim, story, incident, person and number against the candidate's materials given above the answers. Anything they do not state is invented, and an invented detail is a lie on an application: quote it as an issue. A joke may exaggerate how a real fact felt, but a new event, person, number, habit or detail inside it is invented too. Credit is checked too: work the materials say was done with a team ("worked with the platform team on…") written as the candidate's alone ("I cut") is an overclaim, and work they say the candidate built written as a team's ("we built the billing service") undersells it. Quote either.

A joke, a metaphor, a comparison or wordplay is an issue: quote it. So is any tool, feature, role or claim ("led the development") the materials do not state. So are the words passionate, leverage, delve, thrilled, cutting-edge, seamless, a list of three, and a not-X-but-Y contrast.

An answer in a language other than its question's, or one that mixes two languages, is an issue: quote the words in the other language.

An answer that skips the question asked (a "why a startup" answer that never says why) is an issue: say what it leaves out.

Do not nitpick. If a sharp recruiter would believe a person typed it in a couple of minutes, it is human: no issues. Otherwise quote the exact words or describe the exact pattern for each issue.

Reply with JSON only: {"reviews":[{"name":"<name>","human":true or false,"issues":["<exact words or pattern> - <why it reads as AI>"]}]}`;

const FIXER = `You rewrite job-application answers so they read like the candidate typed them, in their own voice.

Rules:
- Fix every issue listed for an answer. Keep every fact, number, name and claim the materials support; add none they do not. A detail the review calls invented goes, even if the answer gets shorter.
- Credit each piece of work exactly as the materials do: "I built" what they say the candidate built, "we" or "with the team" only for what they say was done with a team.
- Answer the question asked, from the candidate's side. The first sentence is about the candidate, never a description of the company.
- First person, plain words, contractions where natural. Mix short and longer sentences. One concrete detail beats three adjectives. No summary line at the end.
- No jokes, metaphors or comparisons: plain facts in 2 to 4 short sentences, unless the question itself says how long the answer must be. Never passionate, leverage, delve, thrilled, cutting-edge, seamless or "led the development".
- Write each answer in its question's language: words quoted from the materials are translated, never pasted in English into a Spanish answer.
- Keep the length the answer had (or shorter), unless an issue asks for another length. No dashes, exclamation marks, semicolons, lists, markdown or emojis.

Reply with JSON only: {"answers":[{"name":"<name>","value":"<the rewritten answer>"}]}`;

const Review = z.object({
  reviews: z.array(z.object({ name: z.string(), human: z.boolean(), issues: z.array(z.string()).default([]) })),
});
const Rewrite = z.object({ answers: z.array(z.object({ name: z.string(), value: Prose })) });

export const MAX_ROUNDS = 4;
/** What one validate + fix round may take on a slow model: no round starts without it. */
const ROUND_MS = 30_000;

export interface Draft {
  name: string;
  label: string;
  value: string;
  /** Rules of its own (a length, say): what it returns goes to the fixer with the rest. */
  check?: (value: string) => string[];
}

export interface HumanizeReport {
  rounds: number;
  /** The validator's last word: nothing AI-like left. False when the rounds or the time ran out first. */
  clean: boolean;
  /** Answers rewritten, counted once per round. */
  fixed: number;
}

/** Validate → fix → validate… until the validator finds nothing AI-like. Returns the final answers by field name. */
export async function humanize(
  drafts: Draft[],
  opts: { context: string; deadline: number; company?: string; rounds?: number; complete?: typeof completeJson },
): Promise<{ values: Map<string, string>; report: HumanizeReport }> {
  const complete = opts.complete ?? completeJson;
  const values = new Map(drafts.map((d) => [d.name, d.value]));
  const question = new Map(drafts.map((d) => [d.name, d.label]));
  const report: HumanizeReport = { rounds: 0, clean: false, fixed: 0 };

  while (values.size && report.rounds < (opts.rounds ?? MAX_ROUNDS) && Date.now() + ROUND_MS < opts.deadline) {
    report.rounds++;
    const answers = [...values].map(([name, answer]) => ({ name, question: question.get(name), answer }));

    // 1. validate: RADAR's checks, then the reviewer.
    const issues = new Map<string, string[]>();
    for (const a of answers) {
      const own = drafts.find((d) => d.name === a.name)?.check?.(a.answer) ?? [];
      const tells = [...own, ...aiTells(a.answer, opts.company)];
      if (tells.length) issues.set(a.name, tells);
    }
    let reviewed = false;
    try {
      // The reviewer reads the materials too, so it can catch a detail they do not back up.
      const { text } = await complete(
        VALIDATOR,
        `${opts.context}\n\n<answers>\n${JSON.stringify(answers)}\n</answers>`,
        { deadline: opts.deadline, schema: Review },
      );
      const review = Review.safeParse(JSON.parse(unfence(text)));
      if (review.success) {
        reviewed = true;
        for (const r of review.data.reviews)
          if (values.has(r.name) && (!r.human || r.issues.length))
            issues.set(r.name, [...(issues.get(r.name) || []), ...r.issues]);
      }
    } catch {
      // The reviewer is unavailable this round: RADAR's own checks still decide what to fix.
    }
    if (!issues.size) {
      report.clean = reviewed;
      break;
    }

    // 2. fix only what was flagged.
    const flagged = [...issues].map(([name, list]) => ({
      name,
      question: question.get(name),
      answer: values.get(name),
      issues: list,
    }));
    try {
      const { text } = await complete(
        FIXER,
        `${opts.context}\n\n<answers_to_fix>\n${JSON.stringify(flagged)}\n</answers_to_fix>`,
        { deadline: opts.deadline, schema: Rewrite },
      );
      const rewrite = Rewrite.safeParse(JSON.parse(unfence(text)));
      if (!rewrite.success) break;
      for (const a of rewrite.data.answers)
        if (issues.has(a.name) && a.value.trim()) {
          values.set(a.name, a.value.trim().slice(0, 2000));
          report.fixed++;
        }
    } catch {
      break; // keep the answers as they are; the scrub below still runs
    }
  }

  for (const [name, value] of values) values.set(name, scrub(value));
  return { values, report };
}
