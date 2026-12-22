// An AI keys API that remembers, for the page tests. Every key in it is invented.
import type { Page } from '@playwright/test';
import type { SavedKey } from '../../src/lib/ai/providers';

export const row = (id: string, provider: SavedKey['provider'], over: Partial<SavedKey> = {}): SavedKey => ({
  id,
  provider,
  label: null,
  base_url: null,
  model: null,
  enabled: true,
  pin_tailor: false,
  pin_quick: false,
  last4: 'x7Qa',
  last_used_at: null,
  last_error: null,
  last_error_at: null,
  ...over,
});
/** Answers /api/settings/ai-keys from `keys`. Returns the list every change is added to. */
export async function mockKeys(page: Page, keys: SavedKey[], { full = true, refuse = '' } = {}) {
  const calls: unknown[] = [];
  await page.route('**/api/settings/ai-keys/models**', (r) =>
    r.fulfill({ json: { models: ['openrouter/free', 'llama-4-scout', 'openai/gpt-oss-20b'] } }),
  );
  await page.route(/\/api\/settings\/ai-keys(\?.*)?$/, async (route) => {
    const q = route.request();
    if (q.method() === 'GET') return route.fulfill({ json: { available: true, full, shared: true, keys } });
    const body = q.postDataJSON();
    calls.push(q.method() === 'DELETE' ? { deleted: new URL(q.url()).searchParams.get('id') } : body);
    if (refuse) return route.fulfill({ status: 500, json: { error: refuse } });
    if (q.method() === 'POST') {
      if (body.key.includes('wrong'))
        return route.fulfill({ status: 400, json: { error: 'Groq did not accept this key.' } });
      keys = [...keys, row('new', body.provider, { ...body, key: undefined, last4: body.key.slice(-4) })];
      return route.fulfill({ json: { ok: true, id: 'new', last4: body.key.slice(-4) } });
    }
    if (q.method() === 'DELETE') keys = keys.filter((k) => !q.url().endsWith(k.id));
    return route.fulfill({ json: { ok: true } });
  });
  return calls;
}
