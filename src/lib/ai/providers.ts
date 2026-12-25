// The AI providers an account can add a key for (Settings > AI keys and the onboarding step). Names, official key
// pages and default models only, so the browser may load it. Checked against each provider's own docs on 2026-12-22.

interface Provider {
  name: string;
  /** The provider's own page where a key is made. */
  keyUrl: string;
  /** Its OpenAI-style API. Gemini and Claude have calls of their own (tailor.ts). */
  base?: string;
  /** The model used until the account picks one. Gemini goes on to its other free models when this one is busy. */
  model: string;
  /** What it gives away, in a sentence. Only for a provider whose keys work without paying. */
  free?: string;
  /** How its keys start. */
  starts: string;
}

/** In the order they are offered: what can be used for free first. */
export const PROVIDERS = {
  groq: {
    name: 'Groq',
    keyUrl: 'https://console.groq.com/keys',
    base: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b',
    free: 'It is free.',
    starts: 'gsk_',
  },
  gemini: {
    name: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    model: 'gemini-3.8-flash',
    free: 'It is free.',
    starts: 'AIza',
  },
  openrouter: {
    name: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/keys',
    base: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free',
    free: 'It is free, and so are the models whose name ends in :free.',
    starts: 'sk-or-',
  },
  anthropic: {
    name: 'Anthropic Claude',
    keyUrl: 'https://platform.claude.com/keys/api-keys',
    model: 'claude-opus-5-6',
    starts: 'sk-ant-',
  },
  openai: {
    name: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    base: 'https://api.openai.com/v1',
    model: 'gpt-6.1-terra',
    starts: 'sk-',
  },
  mistral: {
    name: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    base: 'https://api.mistral.ai/v1',
    model: 'mistral-large-latest',
    starts: '',
  },
  deepseek: {
    name: 'DeepSeek',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    base: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    starts: 'sk-',
  },
  together: {
    name: 'Together AI',
    keyUrl: 'https://api.together.ai/settings/api-keys',
    base: 'https://api.together.ai/v1',
    model: 'deepseek-ai/DeepSeek-V4.1-Flash-1017',
    starts: '',
  },
  cerebras: {
    name: 'Cerebras',
    keyUrl: 'https://cloud.cerebras.ai',
    base: 'https://api.cerebras.ai/v1',
    model: 'gpt-oss-120b',
    starts: 'csk-',
  },
  xai: {
    name: 'xAI',
    keyUrl: 'https://console.x.ai',
    base: 'https://api.x.ai/v1',
    model: 'grok-4.7',
    starts: 'xai-',
  },
} as const satisfies Record<string, Provider>;

export type ProviderId = keyof typeof PROVIDERS;
/** Where a saved key belongs: a provider above, or a server of the account's own with an OpenAI-style API. */
export type KeyProvider = ProviderId | 'custom';
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** What an AI call is for. A key can be pinned to either: resume tailoring with cover letters, or everything else. */
export type Task = 'tailor' | 'quick';

/** Why an account's AI could not run: it has no key, or none of its keys could answer (limit, credit, refused). */
export type KeyCode = 'no_key' | 'key_failed';
/** The response header that carries it, and the event useApi makes of it: AddKeyDialog answers that one. */
export const KEY_HEADER = 'x-radar-key';
export const KEY_EVENT = 'radar:add-key';
export const NO_KEY = 'Add your free AI key in Settings to use this.';

/** One saved key as Settings sees it: never the key, only its last 4 characters. */
export interface SavedKey {
  id: string;
  provider: KeyProvider;
  label: string | null;
  base_url: string | null;
  model: string | null;
  enabled: boolean;
  pin_tailor: boolean;
  pin_quick: boolean;
  last4: string;
  last_used_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
}

/** What a key is called on screen and in messages. */
export const keyName = (k: { provider: KeyProvider; label?: string | null }) =>
  k.provider === 'custom' ? k.label || 'Your server' : PROVIDERS[k.provider].name;
