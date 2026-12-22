// The cover letter kept with a tailored resume. It is drafted while the resume is planned (autopilot/overclock.ts),
// goes through the humanize loop, whose reviewer also checks every claim against the resume, and loses any sentence
// with a figure, a tool or a story your own materials do not have.
import { z } from 'zod';
import { completeJson, parseJsonReply, Prose, TailorError } from '@/lib/ai/tailor';
import { dropInventedScene, dropSourceClaim, figureCheck } from '@/lib/apply/answers';
import { humanize, STOCK_PHRASES } from '@/lib/apply/humanize';

const Letter = z.object({ letter: Prose });
/** Under this it is a note, not a letter. */
const MIN_WORDS = 90;
const TOTAL_MS = 170_000;
/** Kept free for the review after the draft. */
const REVIEW_MS = 60_000;
/**
 * Review and rewrite, twice. A reviewer asked four times about a whole letter finds something every time: measured on
 * the free Gemini, rounds three and four took a minute and more, and the letter was never called clean after them.
 */
const ROUNDS = 2;

const LETTER = `You write the candidate's cover letter for one job, as the candidate would type it.

Shape: 180 to 260 words in three short paragraphs with an empty line between them. First why this company and this role, then the two strongest matching proofs from the resume, then a plain close.

Rules:
- Use only facts from the resume and the profile. Never invent employers, titles, dates, numbers, tools or links. Work the resume says was done with a team is credited to the team.
- Something the posting asks for that the resume does not show is never claimed.
- Write about the company without its numbers and its tools: a sentence with a figure or a tool the resume does not have is cut afterwards.
- First person, plain words, contractions ("I'm", "I've"), short and longer sentences mixed. No jokes, no flattery, no "Dear Hiring Manager".
- Never write: ${STOCK_PHRASES.join(', ')}. No emojis, exclamation marks, dashes, semicolons, lists or markdown.

Reply with JSON only: {"letter":"<the letter, paragraphs separated by \\n\\n>"}`;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** "8x8, Inc." as a letter names it. */
const shortName = (company: string) =>
  company.replace(/[\s,]+(inc|llc|ltd|limited|gmbh|pvt|private|corp|corporation|co)\b.*$/i, '');

/** Whose letter it is and for what. */
export interface LetterFor {
  company: string;
  title: string;
  /** Your resume, skills and years. Never the posting: what it asks for would then count as yours. */
  facts: string;
}

/**
 * What code takes out of a letter whatever the models said. The company and the title may have a figure, a dot or a
 * tool in them ("8x8", "Tonic.ai", "Java Developer"), so they are no claim and are left out of the check. Pure.
 */
export function checkedLetter(letter: string, { company, title, facts }: LetterFor) {
  const check = figureCheck(facts);
  const names = [company, shortName(company), title].filter(Boolean).sort((a, b) => b.length - a.length);
  const sign = (i: number) => String.fromCharCode(0xe000 + i);
  const kept = names
    .reduce((text, name, i) => text.replaceAll(name, sign(i)), letter)
    .split(/\n{2,}/)
    .map((p) => dropInventedScene(dropSourceClaim(check(p))))
    .filter(Boolean)
    .join('\n\n');
  return names.reduce((text, name, i) => text.replaceAll(sign(i), () => name), kept);
}

/** The letter in a reply; '' when there is none. */
const letterIn = (reply: string) => {
  try {
    return Letter.parse(parseJsonReply(reply)).letter.trim();
  } catch {
    return '';
  }
};

/**
 * Drafted, humanized and checked. `context` holds the posting, the profile and the resume. A letter that is unreadable,
 * or too short once the check is done with it, is written once more; then it throws a TailorError.
 */
export async function writeLetter(context: string, about: LetterFor): Promise<string> {
  const end = Date.now() + TOTAL_MS;
  for (let attempt = 0; ; attempt++) {
    const { text } = await completeJson(LETTER, context, { deadline: end - REVIEW_MS, schema: Letter });
    const draft = letterIn(text);
    let letter = '';
    if (words(draft) >= MIN_WORDS) {
      const { values } = await humanize(
        [
          {
            name: 'letter',
            label: 'Cover letter (180 to 260 words in three paragraphs with an empty line between them)',
            value: draft,
            check: (v) => (words(v) < MIN_WORDS ? ['too short: it must stay a letter of 180 to 260 words'] : []),
          },
        ],
        { context, deadline: end, company: about.company, rounds: ROUNDS },
      );
      const read = values.get('letter') || '';
      letter = checkedLetter(words(read) < MIN_WORDS ? draft : read, about);
    }
    if (words(letter) >= MIN_WORDS) return letter;
    if (attempt || Date.now() > end - REVIEW_MS)
      throw new TailorError('The AI wrote no usable cover letter. Try again.', 502);
  }
}
