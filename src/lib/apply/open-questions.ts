// Open questions (migration 051): what a form asked and RADAR left to you, kept with the job that asked, so
// Preferences can list the questions asked most and take one answer for every later form. Only questions one answer
// fits everywhere: never your own boxes (consents, declarations), pay, a cover letter, "why this company", a
// follow-up to another question, or anything that reads like a secret.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { cleanKit, JOB_SPECIFIC, learnKey } from '@/lib/validate';
import { mayRemember, optionsHash } from './answer-bank';
import { FOLLOW_UP, isExpectedPay, TAKE_HOME, type FilledField } from './answers';
import { isHiringNote } from './note';
import { SECRET } from './sent';

/** A field as /api/apply/prepare answers it: `suggest` is a remembered answer waiting for your OK. */
type Asked = FilledField & { suggest?: string };

// A box of words or one choice from a list. ponytail: several choices from a list are left out, Preferences has no
// control for them yet; add 'multiselect' with checkboxes when such questions turn out to be common.
const KINDS = ['text', 'textarea', 'select', 'tel', 'url', 'email', 'number'];

// Your own declarations: work authorisation, sponsorship, 18+, self-ID, citizenship. The same kinds as DECLARATION in
// extension/fill.js, which holds a form's send when RADAR set one. You answer them on the form, never from a list.
const DECLARATION =
  /sponsor|authori[sz](ed|ation) to work|work authori[sz]ation|right to work|eligible to work|legally (able|permitted)|\b18\b|legal age|age of majority|\bgender\b|\bsex\b|\brace\b|ethnic|veteran|disabilit|self[- ]?identif|\boci\b|citizen/i;

/**
 * An answer that belongs to the one job that asked: /api/settings/learn keeps none of these for other forms, so such a
 * question is never listed. It goes by the question's words alone, as that route does: a box listed here by its kind
 * or its hint could not be saved from Preferences, whatever you typed. Pure.
 */
export const forOneJob = (label: string) =>
  JOB_SPECIFIC.test(label) || FOLLOW_UP.test(label) || isHiringNote({ label, type: 'textarea' });

/** Left empty for you, and one answer of yours would fit every form that asks it. Pure. */
export const isOpenQuestion = (f: Asked) =>
  f.by === 'you' &&
  !(Array.isArray(f.value) ? f.value.length : f.value) &&
  !f.suggest &&
  KINDS.includes(f.type) &&
  mayRemember(f.label) &&
  !DECLARATION.test(f.label) &&
  !forOneJob(f.label) &&
  // A salary is kept per company, and Preferences names no company ("Do you accept the expected salary range?").
  !isExpectedPay(f.label) &&
  !TAKE_HOME.test(f.label) &&
  !SECRET.test(f.label);

/**
 * Keep what one job's form left to you: a row per question, written once however often the form is read. Quietly
 * nothing before migration 051. Returns how many questions were kept.
 */
export async function keepOpenQuestions(
  supabase: SupabaseClient,
  userId: string,
  fields: Asked[],
  job: { id: string; company: string },
): Promise<number> {
  const rows = new Map<string, Record<string, unknown> & { question_norm: string }>();
  for (const f of fields.filter(isOpenQuestion)) {
    const options = f.options?.length ? f.options : undefined;
    const key = learnKey(f.label) + '\u0001' + optionsHash(options);
    if (!rows.has(key))
      rows.set(key, {
        user_id: userId,
        question: f.label.trim().slice(0, 600),
        question_norm: learnKey(f.label),
        field_type: f.type,
        options: options ?? null,
        options_hash: optionsHash(options),
        required: f.required,
        job_id: job.id,
        company: job.company.trim().slice(0, 200) || null,
      });
  }
  if (!rows.size) return 0;
  // An answer typed under NEEDS YOU while this form was still being drafted is in the kit by now. That question is
  // answered, and the learn route found no line of it to remove yet. A read that fails takes nothing off the list.
  const { data } = await supabase.from('user_profiles').select('application_kit').eq('id', userId).maybeSingle();
  const learned = cleanKit(data?.application_kit).learned || {};
  for (const [key, row] of rows) if (learned[row.question_norm]) rows.delete(key);
  if (!rows.size) return 0;
  const { error } = await supabase
    .from('open_questions')
    .upsert([...rows.values()], { onConflict: 'user_id,question_norm,options_hash,job_id', ignoreDuplicates: true });
  if (error && !isSchemaMissing(error)) console.error('[OPEN QUESTIONS] not kept:', error.message);
  return error ? 0 : rows.size;
}

export interface OpenQuestion {
  /** learnKey of the question and the hash of its choices: together they name one line of the list. */
  key: string;
  hash: string;
  question: string;
  type: string;
  options: string[] | null;
  required: boolean;
  /** How many forms asked it. */
  asked: number;
  companies: string[];
  lastAskedAt: string;
}

/** Your open questions, the ones asked on most forms first. null before migration 051. */
export async function listOpenQuestions(supabase: SupabaseClient, userId: string): Promise<OpenQuestion[] | null> {
  const out: OpenQuestion[] = [];
  // Every question, a page at a time: PostgREST gives 1,000 rows a call.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc('open_question_list', { uid: userId }).range(from, from + 999);
    if (error) {
      if (isSchemaMissing(error)) return null;
      throw new Error(error.message);
    }
    for (const r of (data || []) as Record<string, unknown>[])
      out.push({
        key: String(r.question_norm),
        hash: String(r.options_hash ?? ''),
        question: String(r.question),
        type: String(r.field_type),
        options: Array.isArray(r.options) ? r.options.map(String) : null,
        required: !!r.required,
        asked: Number(r.asked) || 0,
        companies: Array.isArray(r.companies) ? r.companies.map(String) : [],
        lastAskedAt: String(r.last_asked_at),
      });
    if ((data?.length ?? 0) < 1000) return out;
  }
}

/** A question you answered or dropped leaves the list. Before migration 051 there is nothing to remove. */
export async function forgetOpenQuestion(supabase: SupabaseClient, userId: string, key: string, hash: string) {
  const { error } = await supabase
    .from('open_questions')
    .delete()
    .eq('user_id', userId)
    .eq('question_norm', key)
    .eq('options_hash', hash);
  if (error && !isSchemaMissing(error)) throw new Error(error.message);
}
