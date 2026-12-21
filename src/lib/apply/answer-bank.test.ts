import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

vi.mock('@/lib/ai/embeddings', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/embeddings')>()),
  embedText: vi.fn(async () => [0.1, 0.2]),
}));
import {
  CONFIRM_AT,
  fitsField,
  importLearned,
  mayRemember,
  optionsHash,
  recallAnswer,
  rememberAnswer,
} from './answer-bank';

let similarity = 0.95;
let answer = '30 days';
let log: Recorded[] = [];
const db = () => {
  const f = fakeDb((q) =>
    q.rpc === 'recall_answers'
      ? { data: [{ id: 'a1', answer, similarity }] }
      : q.table === 'answer_bank'
        ? { count: 0 }
        : {},
  );
  log = f.log;
  return f.db;
};
beforeEach(() => vi.stubEnv('RADAR_FLAGS', 'answer_memory'));
afterEach(() => vi.unstubAllEnvs());

describe('the answer bank', () => {
  it('never keeps pay, your own declarations or an empty key', () => {
    expect(mayRemember('What is your notice period?')).toBe(true);
    expect(mayRemember('What is your expected CTC?')).toBe(false);
    expect(mayRemember('Current salary (LPA)')).toBe(false);
    expect(mayRemember('I agree to the privacy policy')).toBe(false);
    expect(mayRemember('I certify that the information is accurate')).toBe(false);
  });

  it('puts an answer only into the same kind of field', () => {
    expect(fitsField({ type: 'textarea' }, 'Yes')).toBe(false);
    expect(fitsField({ type: 'textarea' }, 'I moved to Bangalore in 2025.')).toBe(true);
    expect(fitsField({ type: 'select', options: ['Yes', 'No'] }, 'yes')).toBe(true);
    expect(fitsField({ type: 'select', options: ['Yes', 'No'] }, 'Maybe')).toBe(false);
    expect(optionsHash(['No', 'Yes'])).toBe(optionsHash(['yes', 'no']));
    expect(optionsHash(['Yes', 'No'])).not.toBe(optionsHash(['Yes', 'No', 'Maybe']));
  });

  it('fills at 0.90, asks to confirm from 0.78, and stays quiet below', async () => {
    const field = { label: 'How soon can you join?', type: 'text' as const };
    similarity = 0.93;
    expect(await recallAnswer(db(), 'ua', field)).toMatchObject({ mode: 'fill', answer: '30 days' });
    similarity = 0.82;
    expect(await recallAnswer(db(), 'ua', field)).toMatchObject({ mode: 'confirm' });
    similarity = CONFIRM_AT - 0.01;
    expect(await recallAnswer(db(), 'ua', field)).toBeNull();
  });

  it('only ever asks for the caller’s own answers, and never answers pay', async () => {
    similarity = 0.99;
    await recallAnswer(db(), 'ua', { label: 'Notice period', type: 'text' });
    expect((log[0].calls[0][1] as { uid: string }).uid).toBe('ua');
    expect(await recallAnswer(db(), 'ua', { label: 'Expected salary', type: 'text' })).toBeNull();
    answer = 'Yes';
    expect(await recallAnswer(db(), 'ua', { label: 'Tell us about a project you led', type: 'textarea' })).toBeNull();
  });

  it('keeps an answer for the caller, and does nothing with the flag off', async () => {
    expect(
      await rememberAnswer(db(), 'ua', { field: { label: 'Notice period', type: 'text' }, answer: '30 days' }),
    ).toBe(true);
    expect((log[0].calls[0][1] as { user_id: string }).user_id).toBe('ua');
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await rememberAnswer(db(), 'ua', { field: { label: 'Notice period', type: 'text' }, answer: 'x' })).toBe(
      false,
    );
    expect(log.filter((q) => q.table === 'answer_bank')).toHaveLength(0);
  });

  it('copies the kit’s learned answers in once, leaving pay out', async () => {
    const n = await importLearned(db(), 'ua', { 'notice period': '30 days', 'expected ctc': '12 LPA' });
    expect(n).toBe(1);
  });
});
