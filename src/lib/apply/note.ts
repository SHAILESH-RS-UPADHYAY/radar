// The short note for "Message to the hiring team", "Anything else?" and "Why you?": your own story (Settings → MY STORY),
// told in new words for each job and tied to it in one line (owner, 2026-12-19).

import { NEVER_NAME } from './answers';
import { STOCK_PHRASES } from './humanize';
import type { FormField } from './form';

const NOTE =
  /message (to|for) (the |our )?(hiring|recruit\w*) (team|manager)|hiring team message|note (to|for) (the |our )?(hiring|recruit\w*)|^\W*((is there|do you have) )?anything else\b|^\W*additional (information|comments?)\b|^\W*why you\b|why should we (hire|choose|pick) you|what makes you (a|the|an) (\w+ )?(fit|candidate|person|match)\b/i;

/** A box for a short note about you. One whose hint invites a cover letter gets the letter. Pure. */
export const isHiringNote = (f: Pick<FormField, 'label' | 'type' | 'help' | 'options'>) =>
  ['text', 'textarea'].includes(f.type) &&
  !f.options?.length &&
  NOTE.test(f.label) &&
  !/cover[\s_-]?letter/i.test(`${f.label} ${f.help || ''}`);

const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
const OPENINGS = [
  'Open on the problem that made the candidate build the tool closest to this job.',
  'Open on using their own tools every day, then say what they are for.',
  'Open by saying it is a quick note, then go straight to the habit of building for themselves.',
  'Open on one tool by name and what it does for the candidate, then widen to the rest.',
];
/** For a story that is not about tools the candidate builds. */
const ANY_OPENINGS = [
  'Open on the part of the story closest to this job.',
  'Open on what the candidate does now, then go to the story.',
  'Open by saying it is a quick note, then go straight to the story.',
  'Open on one detail of the story by name, then widen to the rest.',
];
/** How this job's note is told: which opening, and whether the owner's is typed all in lowercase (about half are). Pure. */
export const noteStyle = (job: string, nth = 0, own = true) => ({
  opening: (own ? OPENINGS : ANY_OPENINGS)[(hash(job) + nth) % OPENINGS.length],
  lower: hash(job + '#') % 2 === 0,
});

/** `own` = the owner's account, whose story is about the tools they build. */
export const noteSystem = (
  own: boolean,
) => `You type one short note from the candidate to a hiring team, the way a person types into a box on a form.

- 60 to 110 words, one paragraph, first person, contractions, short and longer sentences mixed.
- The core is <my_story>${own ? ': the candidate builds tools for problems in their own life and uses them every day' : ", in the candidate's own words"}. Tell it in new words. Never copy a sentence from it. ${own ? 'Name the tools it names, spread over the sentences, each with the problem it solved.' : 'Keep the names and details it gives.'}
- Then one line that ties ${own ? "this habit to the company's product" : "it to the company's work"} or to one thing the job text asks for. Use the posting's own words only where they are true of the candidate.
- Facts come only from <my_story>, the resume and the candidate block. No numbers the resume does not give. Never claim a tool, a user count, a team or a result they do not state.
${own ? '- Never name IOTA, FAR Labs or Dizzaract.\n' : ''}- Talk like a message to a person${own ? ': "so i built", "i use it every day"' : ''}. Say what is true of the candidate, never that they match, fit or align with the role.
- No praise of the company, no greeting beyond "hey" or "hi", no sign-off, no summary line, no jokes or metaphors.
- Never write: ${STOCK_PHRASES.join(', ')}. No emojis, exclamation marks, dashes, semicolons, lists or markdown.

Reply with JSON only: {"note":"<the note>"}`;

/** Stiff wording no one types into a box (the Zensar trial, 2026-12-19). */
const STIFF =
  /\b(align(s|ed)? (well )?with|daily challenges|challenges i (face|encounter)|to assist with|utili[sz]\w+|requirements?|this expectation|i am ready to|personal projects demonstrate|my approach (of|to))\b/i;

const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) || [];

/** What is wrong with a note: its length, a sentence copied from the story, a number nothing backs. Pure. */
export function noteProblems(note: string, story: string, sources: string, own = true): string[] {
  const out: string[] = [];
  const w = tokens(note);
  if (w.length < 60 || w.length > 110) out.push(`${w.length} words: it must have 60 to 110`);
  if (!/\b(your|you're|you)\b/i.test(note))
    out.push('nothing ties it to this company: add one line about its product or its posting ("your ...")');
  const told = ` ${tokens(story).join(' ')} `;
  for (let i = 0; i + 12 <= w.length; i++)
    if (told.includes(` ${w.slice(i, i + 12).join(' ')} `)) {
      out.push(`"${w.slice(i, i + 12).join(' ')}" is copied from the candidate's story: say it in new words`);
      break;
    }
  const known = new Set(`${story} ${sources}`.match(/\d+(?:\.\d+)?/g) || []);
  for (const n of note.match(/\d+(?:\.\d+)?/g) || [])
    if (!known.has(n)) out.push(`the number ${n} is in none of the candidate's materials`);
  const stiff = STIFF.exec(note);
  if (stiff) out.push(`"${stiff[0]}" is stiff: say it the way you would to a friend`);
  if (own && NEVER_NAME.test(note)) out.push('it names an employer the candidate never names');
  return out;
}
