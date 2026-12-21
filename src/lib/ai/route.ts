// Whose key an AI call uses (flag `byo_keys`, migration 039). A route that runs AI for an account wraps the work in
// withAccount: inside it, every call goes to that account's own key. Only the admin uses the server's keys: free
// Gemini first, the paid Gemini key (GEMINI_PAID_API_KEY) when free answers 429, and Claude first for resume
// tailoring. With the flag off, every call uses the server's keys as before.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readEnv } from '@/lib/env';
import { planOf } from '@/lib/plans';
import { loadKeys } from './keys';
import { flagFor } from '@/lib/user-flags';

export type KeyProvider = 'gemini' | 'anthropic';
interface Account {
  userId: string;
  admin: boolean;
  keys: Partial<Record<KeyProvider, string>>;
  /** Resume tailoring: the admin's run goes to Claude first. */
  task?: 'tailor';
  /** Set once free Gemini answered 429 for the admin. */
  paid?: boolean;
}
const store = new AsyncLocalStorage<Account>();

/** Run `work` with this account's AI keys. */
export async function withAccount<T>(
  supabase: SupabaseClient,
  userId: string,
  work: () => Promise<T>,
  task?: 'tailor',
): Promise<T> {
  if (!(await flagFor(supabase, userId, 'byo_keys'))) return work();
  const [plan, keys] = await Promise.all([planOf(supabase, userId), loadKeys(supabase, userId)]);
  return store.run({ userId, admin: plan === 'admin', keys, task }, work);
}

/** The account the current AI call runs for, if any. */
export const currentAccount = () => store.getStore();

const ENV: Record<string, string> = {
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  grok: 'XAI_API_KEY',
};

/** The key for one provider in this call, or undefined when this account may not use it. */
export function keyFor(provider: string): string | undefined {
  const a = store.getStore();
  if (!a || a.admin) {
    if (provider === 'gemini' && a?.paid)
      return readEnv('GEMINI_PAID_API_KEY') || readEnv('GEMINI_API_KEY') || undefined;
    return readEnv(ENV[provider]) || undefined;
  }
  return a.keys[provider as KeyProvider];
}

/** The admin's free Gemini answered 429: the rest of this call uses the paid key, when there is one. */
export function switchToPaidGemini(): boolean {
  const a = store.getStore();
  if ((a && !a.admin) || a?.paid || !readEnv('GEMINI_PAID_API_KEY')) return false;
  if (a) a.paid = true;
  return !!a;
}

/** Claude first for the admin's resume tailoring, when the server has an Anthropic key. */
export const preferClaude = () => {
  const a = store.getStore();
  return !!a?.admin && a.task === 'tailor' && !!readEnv('ANTHROPIC_API_KEY');
};
