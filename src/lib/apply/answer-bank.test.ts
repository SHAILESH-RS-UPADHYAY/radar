import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, type Recorded } from '@/lib/supabase/fake';

const { embedQueries } = vi.hoisted(() => ({ embedQueries: vi.fn() }));
vi.mock('@/lib/ai/embeddings', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/embeddings')>()),
  embedText: vi.fn(async () => [0.1, 0.2]),
  embedQueries,
}));
import {
  CONFIRM_AT,
  fitsField,
  importLearned,
  mayRemember,
  optionsHash,
  recallAnswers,
  rememberAnswer,
} from './answer-bank';
import type { FormField } from './form';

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
/** The answer that was written. */
const kept = () => log.find((q) => q.table === 'answer_bank')!.calls[0][1];
/** Memory's answer for one field. */
const recallAnswer = async (
  d: ReturnType<typeof db>,
  uid: string,
  field: Pick<FormField, 'label' | 'type' | 'options'>,
) => (await recallAnswers(d, uid, [field]))[0];
beforeEach(() => {
  vi.stubEnv('RADAR_FLAGS', 'answer_memory');
  embedQueries.mockReset().mockImplementation(async (texts: string[]) => texts.map(() => [0.1, 0.2]));
});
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

  it('looks up all of a form\u2019s questions with one embedding request, and gives the answers in their order', async () => {
    similarity = 0.95;
    answer = '30 days';
    const fields = [
      { label: 'Notice period', type: 'text' as const },
      { label: 'Expected salary', type: 'text' as const },
      { label: 'I agree to the privacy policy', type: 'text' as const },
      { label: 'How soon can you join?', type: 'text' as const },
    ];
    const found = await recallAnswers(db(), 'ua', fields);
    expect(embedQueries.mock.calls).toEqual([[['Notice period', 'How soon can you join?']]]);
    expect(found.map((hit) => hit?.answer ?? null)).toEqual(['30 days', null, null, '30 days']);
    expect(log.filter((q) => q.rpc === 'recall_answers')).toHaveLength(2);
  });

  it('goes on without memory when the embedding is refused or slow: the form does not wait for it', async () => {
    embedQueries.mockRejectedValue(new Error('Gemini embedding quota for today is spent'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await recallAnswers(db(), 'ua', [{ label: 'Notice period', type: 'text' }])).toEqual([null]);
    expect(log.filter((q) => q.rpc === 'recall_answers')).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith('[MEMORY] not asked:', 'Gemini embedding quota for today is spent');
    warn.mockRestore();
  });

  it('asks nothing when no question may be remembered, or with the flag off', async () => {
    expect(await recallAnswers(db(), 'ua', [{ label: 'Expected salary', type: 'text' }])).toEqual([null]);
    vi.stubEnv('RADAR_FLAGS', '');
    expect(await recallAnswers(db(), 'ua', [{ label: 'Notice period', type: 'text' }])).toEqual([null]);
    expect(embedQueries).not.toHaveBeenCalled();
  });

  it('knows a box of digits as a text box: a page sends it as text, a form read ahead as a number', async () => {
    similarity = 0.95;
    answer = '3';
    const field = { label: 'How many years have you worked with Python?', type: 'number' as const };
    expect(await recallAnswer(db(), 'ua', field)).toMatchObject({ mode: 'fill', answer: '3' });
    expect((log[0].calls[0][1] as { ftype: string }).ftype).toBe('text');
    expect(await rememberAnswer(db(), 'ua', { field, answer: '3' })).toBe(true);
    expect((kept() as { field_type: string }).field_type).toBe('text');
    answer = '30 days';
  });

  it('keeps an answer for the caller, and does nothing with the flag off', async () => {
    expect(
      await rememberAnswer(db(), 'ua', { field: { label: 'Notice period', type: 'text' }, answer: '30 days' }),
    ).toBe(true);
    expect((kept() as { user_id: string }).user_id).toBe('ua');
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
