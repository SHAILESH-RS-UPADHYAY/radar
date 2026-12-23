import { describe, expect, it, vi } from 'vitest';
import { called, fakeDb, methods } from '@/lib/supabase/fake';
import { optionsHash } from './answer-bank';
import type { FilledField } from './answers';
import { forgetOpenQuestion, forOneJob, isOpenQuestion, keepOpenQuestions, listOpenQuestions } from './open-questions';

const field = (label: string, over: Partial<FilledField & { suggest: string }> = {}) => ({
  name: label.toLowerCase().replace(/\W+/g, '_'),
  label,
  type: 'text' as FilledField['type'],
  required: false,
  value: '' as string | string[],
  by: 'you' as FilledField['by'],
  ...over,
});

describe('isOpenQuestion', () => {
  it('takes a question left empty for you that one answer fits on every form', () => {
    expect(isOpenQuestion(field('Which city do you live in?'))).toBe(true);
    expect(isOpenQuestion(field('Do you have a driving licence?', { type: 'select', options: ['Yes', 'No'] }))).toBe(
      true,
    );
    expect(isOpenQuestion(field('Describe the largest system you have run', { type: 'textarea' }))).toBe(true);
    // A box of digits, as a form read ahead names it.
    expect(isOpenQuestion(field('How many years have you worked with Python?', { type: 'number' }))).toBe(true);
  });

  it('leaves out what RADAR answered, what waits for your OK, and what Preferences has no control for', () => {
    expect(isOpenQuestion(field('Which city do you live in?', { value: 'Pune', by: 'profile' }))).toBe(false);
    expect(isOpenQuestion(field('Which city do you live in?', { by: 'ai' }))).toBe(false);
    expect(isOpenQuestion(field('Which city do you live in?', { suggest: 'Pune' }))).toBe(false);
    expect(isOpenQuestion(field('Resume', { type: 'file' }))).toBe(false);
    expect(isOpenQuestion(field('Tools you use', { type: 'multiselect', options: ['Git', 'Jira'], value: [] }))).toBe(
      false,
    );
  });

  it('never keeps your own boxes, pay, a question about one job, a follow-up or a secret', () => {
    for (const label of [
      'I agree to the privacy policy',
      'Do you consent to a background check?',
      'What is your expected CTC?',
      'Why do you want to work at Acme?',
      'Cover letter',
      'If yes, please explain',
      'Are you willing to complete a take-home assignment?',
      'Passport number',
      'Message to the hiring team',
    ])
      expect(isOpenQuestion(field(label)), label).toBe(false);
  });

  it('never keeps what Preferences could not save: the learn route refuses it by the question alone', () => {
    // A note box whose hint asks for a cover letter is no hiring note on the form, and the learn route sees no hint.
    const note = field('Anything else you would like us to know?', {
      type: 'textarea',
      help: 'You can paste your cover letter here.',
    });
    expect(forOneJob(note.label)).toBe(true);
    expect(isOpenQuestion(note)).toBe(false);
    expect(isOpenQuestion(field('Message to the hiring team', { type: 'url' }))).toBe(false);
    // A salary is saved for one company, and Preferences has none to name.
    expect(isOpenQuestion(field('Do you accept the expected salary range for this role?'))).toBe(false);
    expect(forOneJob('Which city do you live in?')).toBe(false);
  });

  it('never keeps a declaration: work authorisation, sponsorship, 18+, self-ID, citizenship', () => {
    const yesNo = { type: 'select' as const, options: ['Yes', 'No'] };
    for (const label of [
      'Are you legally authorized to work in India?',
      'Do you have the right to work in the UK?',
      'Will you now or in the future require visa sponsorship?',
      'Are you at least 18 years of age?',
      'Gender',
      'What is your race or ethnicity?',
      'Veteran status',
      'Do you have a disability?',
      'Are you an Indian citizen?',
      'Do you hold an OCI card?',
    ])
      expect(isOpenQuestion(field(label, yesNo)), label).toBe(false);
    // Whole words only: "embrace" is not a question about race.
    expect(isOpenQuestion(field('How do you embrace feedback from a code review?'))).toBe(true);
  });
});

describe('keepOpenQuestions', () => {
  const job = { id: 'job-1', company: ' Acme ' };

  it('writes one row per open question, once per job, and nothing else', async () => {
    const { db, log } = fakeDb();
    const kept = await keepOpenQuestions(
      db,
      'ua',
      [
        field('Which city do you live in?', { required: true }),
        // The same question twice on one form is one row.
        field('Which city do you live in? *'),
        field('Do you have a driving licence?', { type: 'select', options: ['Yes', 'No'] }),
        field('What is your expected CTC?'),
        field('First name', { value: 'Asha', by: 'profile' }),
      ],
      job,
    );
    expect(kept).toBe(2);
    expect(log.map((q) => q.table)).toEqual(['user_profiles', 'open_questions']);
    const [, rows, how] = log[1].calls[0] as [string, Record<string, unknown>[], unknown];
    expect(how).toEqual({ onConflict: 'user_id,question_norm,options_hash,job_id', ignoreDuplicates: true });
    expect(rows).toEqual([
      {
        user_id: 'ua',
        question: 'Which city do you live in?',
        question_norm: 'which city do you live in',
        field_type: 'text',
        options: null,
        options_hash: '',
        required: true,
        job_id: 'job-1',
        company: 'Acme',
      },
      {
        user_id: 'ua',
        question: 'Do you have a driving licence?',
        question_norm: 'do you have a driving licence',
        field_type: 'select',
        options: ['Yes', 'No'],
        options_hash: optionsHash(['Yes', 'No']),
        required: false,
        job_id: 'job-1',
        company: 'Acme',
      },
    ]);
  });

  it('leaves out a question you answered under NEEDS YOU while the form was still being drafted', async () => {
    const kit = (learned: Record<string, string>) =>
      fakeDb((q) => (q.table === 'user_profiles' ? { data: { application_kit: { learned } } } : {}));
    const asked = [field('Which city do you live in?'), field('Do you have a driving licence?')];
    const one = kit({ 'which city do you live in': 'Pune' });
    expect(await keepOpenQuestions(one.db, 'ua', asked, job)).toBe(1);
    expect(called(one.log[0], 'eq', 'id', 'ua')).toBe(true);
    const [, rows] = one.log[1].calls[0] as [string, { question_norm: string }[]];
    expect(rows.map((r) => r.question_norm)).toEqual(['do you have a driving licence']);
    // Both answered: nothing is written.
    const both = kit({ 'which city do you live in': 'Pune', 'do you have a driving licence': 'Yes' });
    expect(await keepOpenQuestions(both.db, 'ua', asked, job)).toBe(0);
    expect(both.log.map((q) => q.table)).toEqual(['user_profiles']);
  });

  it('touches no table when the form left nothing open', async () => {
    const { db, log } = fakeDb();
    expect(await keepOpenQuestions(db, 'ua', [field('First name', { value: 'Asha', by: 'profile' })], job)).toBe(0);
    expect(log).toHaveLength(0);
  });

  it('keeps nothing, without a word, before migration 051', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const missing = fakeDb(() => ({ error: { code: 'PGRST205', message: 'no table open_questions' } }));
    expect(await keepOpenQuestions(missing.db, 'ua', [field('Which city do you live in?')], job)).toBe(0);
    expect(said).not.toHaveBeenCalled();
    const broken = fakeDb(() => ({ error: { code: '57014', message: 'statement timeout' } }));
    expect(await keepOpenQuestions(broken.db, 'ua', [field('Which city do you live in?')], job)).toBe(0);
    expect(said).toHaveBeenCalledOnce();
    said.mockRestore();
  });
});

describe('listOpenQuestions', () => {
  const row = (n: number) => ({
    question_norm: 'q ' + n,
    options_hash: '',
    question: 'Q ' + n + '?',
    field_type: 'text',
    options: null,
    required: false,
    asked: 1,
    companies: null,
    last_asked_at: '2026-12-23T00:00:00Z',
  });

  it('gives each question as the panel reads it', async () => {
    const { db, log } = fakeDb(() => ({
      data: [
        {
          ...row(1),
          options_hash: 'ab12',
          field_type: 'select',
          options: ['Yes', 'No'],
          required: true,
          asked: '3',
          companies: ['Acme', 'Borealis'],
        },
      ],
    }));
    expect(await listOpenQuestions(db, 'ua')).toEqual([
      {
        key: 'q 1',
        hash: 'ab12',
        question: 'Q 1?',
        type: 'select',
        options: ['Yes', 'No'],
        required: true,
        asked: 3,
        companies: ['Acme', 'Borealis'],
        lastAskedAt: '2026-12-23T00:00:00Z',
      },
    ]);
    expect(log[0].rpc).toBe('open_question_list');
    expect(called(log[0], 'rpc', { uid: 'ua' })).toBe(true);
  });

  it('reads every page: a full one is followed by the next', async () => {
    const { db, log } = fakeDb((q) => ({
      data: called(q, 'range', 0, 999) ? Array.from({ length: 1000 }, (_, i) => row(i)) : [row(1000), row(1001)],
    }));
    expect(await listOpenQuestions(db, 'ua')).toHaveLength(1002);
    expect(log).toHaveLength(2);
    expect(called(log[1], 'range', 1000, 1999)).toBe(true);
  });

  it('is null before migration 051, and fails aloud on any other error', async () => {
    const missing = fakeDb(() => ({ error: { code: 'PGRST202', message: 'no function open_question_list' } }));
    expect(await listOpenQuestions(missing.db, 'ua')).toBeNull();
    const broken = fakeDb(() => ({ error: { code: '57014', message: 'statement timeout' } }));
    await expect(listOpenQuestions(broken.db, 'ua')).rejects.toThrow('statement timeout');
  });
});

describe('forgetOpenQuestion', () => {
  it('removes one question of one account, whatever job asked it', async () => {
    const { db, log } = fakeDb();
    await forgetOpenQuestion(db, 'ua', 'which city do you live in', '');
    expect(log[0].table).toBe('open_questions');
    expect(methods(log[0])).toEqual(['delete', 'eq', 'eq', 'eq']);
    expect(called(log[0], 'eq', 'user_id', 'ua')).toBe(true);
    expect(called(log[0], 'eq', 'question_norm', 'which city do you live in')).toBe(true);
    expect(called(log[0], 'eq', 'options_hash', '')).toBe(true);
  });

  it('has nothing to remove before migration 051', async () => {
    const missing = fakeDb(() => ({ error: { code: '42P01', message: 'relation "open_questions" does not exist' } }));
    await expect(forgetOpenQuestion(missing.db, 'ua', 'q', '')).resolves.toBeUndefined();
    const broken = fakeDb(() => ({ error: { code: '57014', message: 'statement timeout' } }));
    await expect(forgetOpenQuestion(broken.db, 'ua', 'q', '')).rejects.toThrow('statement timeout');
  });
});
