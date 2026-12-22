import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeJson } from '@/lib/ai/tailor';
import { checkedLetter, writeLetter } from './letter';

vi.mock('@/lib/ai/tailor', async (real) => ({ ...(await real<object>()), completeJson: vi.fn() }));
afterEach(() => void vi.mocked(completeJson).mockReset());

const facts = 'Built a FastAPI service that reads 3,000 documents a day. Cut the response time from 900 ms to 240 ms.';
const about = { company: 'Acme', title: 'AI Engineer', facts };
const body = (n: number) =>
  Array.from({ length: n }, (_, i) => (i % 9 ? 'word' : 'I') + (i % 9 === 8 ? '.' : '')).join(' ');
/** The AI: its letters one after the other, what the reviewer finds in each round, and the rewrite. */
function ai(letters: string[], { issues = [] as string[][], rewrite = '' } = {}) {
  let drafts = 0;
  vi.mocked(completeJson).mockImplementation(async (_, user) => {
    const reply = user.includes('<answers_to_fix>')
      ? JSON.stringify({ answers: [{ name: 'letter', value: rewrite }] })
      : user.includes('<answers>')
        ? JSON.stringify({ reviews: [{ name: 'letter', human: !issues[0]?.length, issues: issues.shift() ?? [] }] })
        : letters[drafts++];
    return { text: reply, model: 'm' };
  });
  return () => drafts;
}
const written = async () => (await writeLetter(facts, about)).split(' ').length;

describe('what code takes out of a letter', () => {
  it('is figures, tools and sources the resume does not have, and the paragraphs stay', () => {
    const letter = `I built a FastAPI service. It served 5000 clients.

I saw this job on LinkedIn. We cut the response time to 240 ms. I ran it on Kubernetes.`;
    expect(checkedLetter(letter, about)).toBe('I built a FastAPI service.\n\nWe cut the response time to 240 ms.');
  });

  it('is not the name of the company or the role, whatever is in it', () => {
    for (const [company, title, letter] of [
      ['8x8, Inc.', 'AI Engineer', 'I want to work at 8x8. The team at 8x8, Inc. reads what I build.'],
      ['Tonic.ai', 'AI Engineer', 'Tonic.ai makes test data, which I needed myself.'],
      ['MongoDB', 'Java Developer (L3)', 'The Java Developer (L3) role at MongoDB fits what I do.'],
      ['$& Sons', 'AI Engineer', 'I know $& Sons from its search.'],
    ])
      expect(checkedLetter(letter, { company, title, facts }), company).toBe(letter);
    // The posting's own figures and tools are still no claim of yours.
    expect(checkedLetter('I ran MongoDB for 7 years.', { company: 'Acme', title: 'AI Engineer', facts })).toBe('');
  });
});

describe('writing the letter', () => {
  it('sends it through the reviewer, and takes the rewrite', async () => {
    ai([JSON.stringify({ letter: body(120) })], { issues: [['word - repeated']], rewrite: body(130) });
    expect(await written()).toBe(130);
  });

  it('reads one with real line breaks in it, which is no valid JSON', async () => {
    const drafts = ai([`{"letter":"${body(60)}\n\n${body(60)}"}`]);
    expect((await writeLetter(facts, about)).split('\n\n')).toHaveLength(2);
    expect(drafts()).toBe(1);
  });

  it('is done once more when it is unreadable, or when the check leaves too little of it', async () => {
    const good = JSON.stringify({ letter: body(100) });
    const invented = JSON.stringify({ letter: body(120).replaceAll('word.', '12000 clients.') });
    for (const bad of ['I am sorry, here it is:', '{"text":"no letter"}', invented]) {
      const drafts = ai([bad, good]);
      expect(await written(), bad).toBe(100);
      expect(drafts()).toBe(2);
    }
  });

  it('fails after two that are no letter', async () => {
    const drafts = ai(Array(9).fill('{"letter":"I want this job."}'));
    await expect(written()).rejects.toMatchObject({ status: 502 });
    expect(drafts()).toBe(2);
  });
});
