// The cover letter kept with a tailored resume. It is drafted while the resume is planned (autopilot/overclock.ts),
// goes through the humanize loop, whose reviewer also checks every claim against the resume, and loses any sentence
// with a figure, a tool or a story the materials do not have.
import { z } from 'zod';
import { completeJson, Prose, TailorError, unfence } from '@/lib/ai/tailor';
import { dropInventedScene, dropSourceClaim, dropUnsupportedFigures } from '@/lib/apply/answers';
import { humanize, STOCK_PHRASES } from '@/lib/apply/humanize';

const Letter = z.object({ letter: Prose });
/** Under this it is a note, not a letter. */
const MIN_WORDS = 90;
const DRAFT_MS = 110_000;
const TOTAL_MS = 170_000;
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
- First person, plain words, contractions ("I'm", "I've"), short and longer sentences mixed. No jokes, no flattery, no "Dear Hiring Manager".
- Never write: ${STOCK_PHRASES.join(', ')}. No emojis, exclamation marks, dashes, semicolons, lists or markdown.

Reply with JSON only: {"letter":"<the letter, paragraphs separated by \\n\\n>"}`;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** What code takes out of a letter whatever the models said. `materials`: the resume, the profile and the posting. Pure. */
export const checkedLetter = (letter: string, materials: string) =>
  letter
    .split(/\n{2,}/)
    .map((p) => dropInventedScene(dropSourceClaim(dropUnsupportedFigures(p, materials))))
    .filter(Boolean)
    .join('\n\n');

/** Drafted, humanized and checked. `context` holds the posting, the profile and the resume. Throws a TailorError. */
export async function writeLetter(context: string, company: string): Promise<string> {
  const started = Date.now();
  const { text } = await completeJson(LETTER, context, { deadline: started + DRAFT_MS, schema: Letter });
  const draft = Letter.safeParse(JSON.parse(unfence(text) || '{}')).data?.letter.trim() ?? '';
  if (words(draft) < MIN_WORDS) throw new TailorError('The AI wrote no usable cover letter. Try again.', 502);
  const { values } = await humanize(
    [
      {
        name: 'letter',
        label: 'Cover letter (180 to 260 words in three paragraphs with an empty line between them)',
        value: draft,
        check: (v) => (words(v) < MIN_WORDS ? ['too short: it must stay a letter of 180 to 260 words'] : []),
      },
    ],
    { context, deadline: started + TOTAL_MS, company, rounds: ROUNDS },
  );
  const read = values.get('letter') || '';
  return checkedLetter(words(read) < MIN_WORDS ? draft : read, context);
}
