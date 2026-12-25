// The answer bank (flag answer_memory, migration 041): what you answered under NEEDS YOU, kept per account and found
// again by meaning. At 0.90 similarity or more the answer fills the field ("from memory"); from 0.78 it is offered
// for a one-tap confirm; below that the question is yours as before. Never used for your own boxes (consents,
// declarations, YOUR_CALL), never for pay, and only into the same kind of field with the same choices.
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { embedQueries, embedText, toVectorLiteral } from '@/lib/ai/embeddings';
import { withAccount } from '@/lib/ai/route';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { flagFor } from '@/lib/user-flags';
import { learnKey } from '@/lib/validate';
import { isPayQ, YOUR_CALL } from './answers';
import type { FormField } from './form';

export const FILL_AT = 0.9;
export const CONFIRM_AT = 0.78;

/** Choices identify a question as much as its words: "Yes/No" and "Yes/No/Maybe" are different questions. */
export const optionsHash = (options?: string[]) =>
  options?.length
    ? createHash('sha1')
        .update(
          options
            .map((o) => o.trim().toLowerCase())
            .sort()
            .join('\u0001'),
        )
        .digest('hex')
        .slice(0, 16)
    : '';

/**
 * A box of digits is a text box to memory: a page's box arrives as text, and the same question read ahead as a
 * number. One answer serves both.
 */
const kindOf = (type: FormField['type']) => (type === 'number' ? 'text' : type);

/** A text box takes text; a select or multiselect takes one of its own choices. Pure. */
export function fitsField(field: Pick<FormField, 'type' | 'options'>, answer: string): boolean {
  const a = answer.trim();
  if (!a) return false;
  if (field.options?.length) return field.options.some((o) => o.trim().toLowerCase() === a.toLowerCase());
  // A bare Yes/No never goes into a box that asks for words.
  return !(field.type === 'textarea' && /^(yes|no|y|n)$/i.test(a));
}

/** Whether a question may be remembered or answered from memory at all. Pure. */
export const mayRemember = (label: string) => !!learnKey(label) && !YOUR_CALL.test(label) && !isPayQ(label);

/** Keep one answer you gave. Quietly does nothing with the flag off or before migration 041. */
export async function rememberAnswer(
  supabase: SupabaseClient,
  userId: string,
  a: {
    field: Pick<FormField, 'label' | 'type' | 'options'>;
    answer: string;
    site?: string | null;
    jobId?: string | null;
    source?: 'needs_you' | 'learned' | 'import';
  },
): Promise<boolean> {
  if (!mayRemember(a.field.label) || !fitsField(a.field, a.answer)) return false;
  // The server-wide flag, or this account's own from /admin/users. importLearned has checked it already.
  if (a.source !== 'import' && !(await flagFor(supabase, userId, 'answer_memory'))) return false;
  // Without a Gemini key of your own the answer is kept all the same, only not found again by meaning.
  const embedding = await withAccount(supabase, userId, () => embedText(a.field.label)).catch(() => null);
  const { error } = await supabase.from('answer_bank').upsert(
    {
      user_id: userId,
      question: a.field.label.slice(0, 2000),
      question_norm: learnKey(a.field.label),
      embedding: embedding ? toVectorLiteral(embedding) : null,
      field_type: kindOf(a.field.type),
      options_hash: optionsHash(a.field.options),
      answer: a.answer.trim().slice(0, 5000),
      site: a.site ?? null,
      job_id: a.jobId ?? null,
      source: a.source ?? 'needs_you',
    },
    { onConflict: 'user_id,question_norm,field_type,options_hash' },
  );
  if (error && !isSchemaMissing(error)) console.error('[MEMORY] not kept:', error.message);
  return !error;
}

export type Recall = { answer: string; similarity: number; mode: 'fill' | 'confirm'; id: string };

type Asked = Pick<FormField, 'label' | 'type' | 'options'>;

/** The closest remembered answer to one question's vector, when it is close enough and fits the field. */
async function closest(supabase: SupabaseClient, userId: string, field: Asked, q: number[]): Promise<Recall | null> {
  const { data, error } = await supabase.rpc('recall_answers', {
    uid: userId,
    q: toVectorLiteral(q),
    ftype: kindOf(field.type),
    ohash: optionsHash(field.options),
    k: 1,
  });
  if (error) {
    if (!isSchemaMissing(error)) console.error('[MEMORY] recall failed:', error.message);
    return null;
  }
  const best = (data as { id: string; answer: string; similarity: number }[] | null)?.[0];
  if (!best || best.similarity < CONFIRM_AT || !fitsField(field, best.answer)) return null;
  return {
    id: best.id,
    answer: best.answer,
    similarity: best.similarity,
    mode: best.similarity >= FILL_AT ? 'fill' : 'confirm',
  };
}

/**
 * The best remembered answer for each empty field, in the fields' order, null where there is none. The form tab waits
 * for this, so the questions go to Google in one request that waits for no quota (embedQueries), and a form whose
 * request is refused or slow goes on without memory. Until 2026-12-23 each field made its own request and waited out
 * a spent quota: 195 s a question once the day's free requests were used.
 */
export async function recallAnswers(
  supabase: SupabaseClient,
  userId: string,
  fields: Asked[],
): Promise<(Recall | null)[]> {
  const none = fields.map(() => null);
  const asked = fields.filter((f) => mayRemember(f.label));
  if (!asked.length || !(await flagFor(supabase, userId, 'answer_memory'))) return none;
  const vectors = await embedQueries(asked.map((f) => f.label)).catch((e: Error) => {
    console.warn('[MEMORY] not asked:', e.message);
    return null;
  });
  if (!vectors) return none;
  return Promise.all(
    fields.map((f) => {
      const i = asked.indexOf(f);
      return i < 0 ? null : closest(supabase, userId, f, vectors[i]);
    }),
  );
}

/** Count a use of a remembered answer. */
export async function usedAnswer(supabase: SupabaseClient, id: string, userId: string) {
  const { data } = await supabase
    .from('answer_bank')
    .select('times_used')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();
  if (data)
    await supabase
      .from('answer_bank')
      .update({ times_used: (data.times_used || 0) + 1, last_used_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId);
}

/**
 * Copy the Application Kit's learned answers into the bank, once per account (they stay in the kit too). Kit answers
 * have no field type: they are kept as text answers. Pay answers ("pay at <company>") are left out.
 */
export async function importLearned(supabase: SupabaseClient, userId: string, learned: Record<string, string>) {
  if (!(await flagFor(supabase, userId, 'answer_memory'))) return 0;
  const { count, error } = await supabase
    .from('answer_bank')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('source', 'import');
  if (error || count) return 0;
  let n = 0;
  for (const [question, answer] of Object.entries(learned).slice(0, 300))
    if (await rememberAnswer(supabase, userId, { field: { label: question, type: 'text' }, answer, source: 'import' }))
      n++;
  return n;
}
