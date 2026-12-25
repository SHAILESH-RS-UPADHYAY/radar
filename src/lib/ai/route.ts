// Which AI a call goes to (flag `byo_keys`, migrations 039 and 048). A route that runs AI for an account wraps the work
// in withAccount. Inside it every call tries the account's own keys and nothing else, in the order set in Settings > AI
// keys (a key pinned to the call's task goes before the others). RADAR's own keys never do an account's work, the
// admin's included. With the flag off every call uses the server's chain, as before.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readEnv } from '@/lib/env';
import { flagOn } from '@/lib/flags';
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
  keys: OwnKey[];
  task?: 'tailor';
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
  return store.run({ userId, keys: await loadKeys(supabase, userId), task }, work);
}

/** Whether AI can run for this account at all: false when it needs a key of its own and none is on. */
export const canAskAi = (supabase: SupabaseClient, userId: string) =>
  withAccount(supabase, userId, async () => currentAccount()?.keys.length !== 0);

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

/**
 * Whether the current call may use saved keys only. Also true outside an account once byo_keys is on for everyone: a
 * caller that forgot withAccount gets no AI instead of RADAR's key.
 */
export const ownKeysOnly = () => !!currentAccount() || flagOn('byo_keys');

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
  if (ownKeysOnly()) return [];
  let order = Object.keys(SERVER) as ServerProvider[];
  const chosen = readEnv('AI_PROVIDER')?.toLowerCase().replace('grok', 'xai') as ServerProvider | undefined;
  if (chosen && chosen in SERVER) order = [chosen, ...order.filter((o) => o !== chosen)];
  return order.flatMap((provider) => {
    const [keyEnv, modelEnv] = SERVER[provider];
    const key = readEnv(keyEnv);
    const model = readEnv(modelEnv) ?? (provider === 'anthropic' ? 'claude-opus-5' : null);
    return key ? [{ provider, name: PROVIDERS[provider].name, key, model }] : [];
  });
}

/** What a call tries, in order: the account's own keys, the one pinned to the task first. */
export function engines(task: Task = store.getStore()?.task ?? 'quick'): Engine[] {
  const pin = task === 'tailor' ? 'pin_tailor' : 'pin_quick';
  const own = [...(store.getStore()?.keys ?? [])].sort((a, b) => Number(b[pin]) - Number(a[pin]));
  return [...own.map(engineOf), ...serverEngines()];
}
