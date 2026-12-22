// Which AI a call goes to (flag `byo_keys`, migrations 039 and 048). A route that runs AI for an account wraps the work
// in withAccount. Inside it every call tries the account's own keys first, in the order set in Settings > AI keys (a key
// pinned to the call's task goes before the others), and then RADAR's: the free Gemini key for an account, the server's
// whole chain for the admin (Claude first for resume tailoring, the paid Gemini key when the free one answers 429).
// With the flag off, and outside an account, every call uses the server's chain.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readEnv } from '@/lib/env';
import { planOf } from '@/lib/plans';
import { loadKeys, type OwnKey } from './keys';
import { keyName, PROVIDERS, type KeyProvider, type Task } from './providers';
import { flagFor } from '@/lib/user-flags';

/** One key with what is needed to call it. */
export interface Engine {
  provider: KeyProvider;
  /** What messages call it. */
  name: string;
  key: string;
  /** null: the provider's default, which for Gemini is a chain of models. */
  model: string | null;
  /** The address of a custom server. */
  base?: string;
  /** The saved key's row. Unset for RADAR's own keys. */
  own?: string;
}

interface Account {
  userId: string;
  admin: boolean;
  keys: OwnKey[];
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

/** A saved key, ready to be called. */
export const engineOf = (k: OwnKey): Engine => ({
  provider: k.provider,
  name: keyName(k),
  key: k.key,
  model: k.model,
  base: k.base_url ?? undefined,
  own: k.id,
});

/** The account the current AI call runs for, if any. */
export const currentAccount = () => store.getStore();

/** RADAR's own keys and their model overrides, in the order they are tried. */
const SERVER = {
  gemini: ['GEMINI_API_KEY', 'GEMINI_MODEL'],
  groq: ['GROQ_API_KEY', 'GROQ_MODEL'],
  anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'],
  xai: ['XAI_API_KEY', 'XAI_MODEL'],
} as const;
type ServerProvider = keyof typeof SERVER;
export const serverKeyName = (p: KeyProvider) => SERVER[p as ServerProvider]?.[0] ?? 'its key';

/** The server's engines this call may use: AI_PROVIDER first, then every other one whose key is set. */
function serverEngines(): Engine[] {
  const a = store.getStore();
  let order = Object.keys(SERVER) as ServerProvider[];
  const go = (p: ServerProvider) => (order = [p, ...order.filter((o) => o !== p)]);
  if (a && !a.admin) order = ['gemini'];
  else {
    const chosen = readEnv('AI_PROVIDER')?.toLowerCase().replace('grok', 'xai');
    if (chosen && chosen in SERVER) go(chosen as ServerProvider);
    if (a?.task === 'tailor') go('anthropic');
  }
  return order.flatMap((provider) => {
    const [keyEnv, modelEnv] = SERVER[provider];
    const key = (provider === 'gemini' && a?.paid && readEnv('GEMINI_PAID_API_KEY')) || readEnv(keyEnv);
    const model = readEnv(modelEnv) ?? (provider === 'anthropic' ? 'claude-opus-5' : null);
    return key ? [{ provider, name: PROVIDERS[provider].name, key, model }] : [];
  });
}

/** What a call tries, in order: the account's own keys (the one pinned to the task first), then RADAR's. */
export function engines(task: Task = store.getStore()?.task ?? 'quick'): Engine[] {
  const pin = task === 'tailor' ? 'pin_tailor' : 'pin_quick';
  const own = [...(store.getStore()?.keys ?? [])].sort((a, b) => Number(b[pin]) - Number(a[pin]));
  return [...own.map(engineOf), ...serverEngines()];
}

/** The admin's free Gemini answered 429: the same engine on the paid key, now and for the rest of this run. */
export function paidGemini(e: Engine): Engine | null {
  const a = store.getStore();
  const key = readEnv('GEMINI_PAID_API_KEY');
  if (e.own || !a?.admin || !key || e.key === key) return null;
  a.paid = true;
  return { ...e, key };
}
