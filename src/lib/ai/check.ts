// Checking a key before it is saved, and the models it can use: one free call, the provider's own model list. A custom
// server gets the smallest real question instead, which proves its address, key and model at once. Every failure is a
// TailorError in our own words.
import type { Engine } from './route';
import { PROVIDERS } from './providers';
import { askEngine, claude, GEMINI_URL, send } from './tailor';

const CHECK_MS = 15_000;
/** A server at home may load its model for the first question. */
const CUSTOM_CHECK_MS = 30_000;

/** What the providers' lists have in common, plus the fields that tell a chat model from the rest. */
interface Listed {
  id?: string;
  name?: string;
  type?: string;
  capabilities?: { completion_chat?: boolean };
  supportedGenerationMethods?: string[];
  architecture?: { output_modalities?: string[] };
}
const NOT_CHAT =
  /embed|whisper|tts|transcri|audio|speech|voice|realtime|live|image|imagen|veo|lyria|video|sora|dall-e|flux|ocr|rerank|moderation|guard|robotics|computer-use|aqa/i;

/** The ids of the models that can write, free ones first. Pure. */
export function chatModels(data: unknown): string[] {
  const body = data as { data?: Listed[]; models?: Listed[] } | Listed[] | null;
  const list = Array.isArray(body) ? body : (body?.data ?? body?.models ?? []);
  const ids = list
    .filter(
      (m) =>
        (m.capabilities?.completion_chat ?? true) &&
        (!m.type || ['chat', 'model', 'base', 'fine-tuned'].includes(m.type)) &&
        (m.supportedGenerationMethods?.includes('generateContent') ?? true) &&
        (m.architecture?.output_modalities?.includes('text') ?? true),
    )
    .map((m) => (m.id ?? m.name ?? '').replace(/^models\//, ''))
    .filter((id) => id && !NOT_CHAT.test(id));
  const paid = (id: string) => Number(!id.endsWith(':free') && id !== 'openrouter/free');
  return [...new Set(ids)].sort((a, b) => paid(a) - paid(b) || a.localeCompare(b));
}

/** The chat models this key can use. */
export async function modelsOf(e: Engine): Promise<string[]> {
  if (e.provider === 'anthropic')
    return chatModels((await claude(e, CHECK_MS, (api) => api.models.list({ limit: 1000 }))).data);
  if (e.provider === 'gemini')
    return chatModels(
      await send(e, GEMINI_URL + '/models?pageSize=1000', { 'x-goog-api-key': e.key }, { timeout: CHECK_MS }),
    );
  const base = e.base ?? (PROVIDERS as Record<string, { base?: string }>)[e.provider].base;
  const bearer = { authorization: 'Bearer ' + e.key };
  // OpenRouter shows its models to anyone, so its own key check comes first.
  if (e.provider === 'openrouter') await send(e, base + '/key', bearer, { timeout: CHECK_MS });
  return chatModels(await send(e, base + '/models', bearer, { timeout: CHECK_MS }));
}

/** Proves a new key works, or throws what is wrong with it. */
export async function checkKey(e: Engine): Promise<void> {
  if (e.base)
    await askEngine(
      e,
      'Reply with a single JSON object and nothing else.',
      'Reply with {"ok":true}.',
      Date.now() + CUSTOM_CHECK_MS,
    );
  else await modelsOf(e);
}
