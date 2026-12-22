import { afterEach, expect, it, vi } from 'vitest';
import { completeJson } from '@/lib/ai/tailor';
import { checkedLetter, writeLetter } from './letter';

vi.mock('@/lib/ai/tailor', async (real) => ({ ...(await real<object>()), completeJson: vi.fn() }));
afterEach(() => void vi.mocked(completeJson).mockReset());

const resume = 'Built a FastAPI service that reads 3,000 documents a day. Cut the response time from 900 ms to 240 ms.';
const body = (n: number) =>
  Array.from({ length: n }, (_, i) => (i % 9 ? 'word' : 'I') + (i % 9 === 8 ? '.' : '')).join(' ');

it('takes out figures, tools and sources the resume does not have, and keeps the paragraphs', () => {
  const letter = `I built a FastAPI service. It served 5000 clients.

I saw this job on LinkedIn. We cut the response time to 240 ms. I ran it on Kubernetes.`;
  expect(checkedLetter(letter, resume)).toBe('I built a FastAPI service.\n\nWe cut the response time to 240 ms.');
});

it('sends every letter through the reviewer, and takes its rewrite', async () => {
  const replies = [
    { letter: body(120) },
    { reviews: [{ name: 'letter', human: false, issues: ['word - repeated'] }] },
    { answers: [{ name: 'letter', value: body(130) }] },
    { reviews: [{ name: 'letter', human: true, issues: [] }] },
  ];
  vi.mocked(completeJson).mockImplementation(async () => ({ text: JSON.stringify(replies.shift()), model: 'm' }));
  expect((await writeLetter(resume, 'Acme')).split(' ')).toHaveLength(130);
});

it('does not pass a line or two off as a letter', async () => {
  vi.mocked(completeJson).mockResolvedValue({ text: '{"letter":"I want this job."}', model: 'm' });
  await expect(writeLetter(resume, 'Acme')).rejects.toMatchObject({ status: 502 });
});
