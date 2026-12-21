import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '@/lib/supabase/fake';
import { log, redact } from './log';
import { audit } from './audit';

describe('server logs', () => {
  it('take secrets and emails out', () => {
    const out = JSON.stringify(
      redact({
        apiKey: 'AIzaSyD-whatever-1234567890abcdef',
        nested: {
          refresh_token: 'x',
          note: 'failed for asha@example.com with Bearer ya29.abc and sk-ant-api03-ABCDEFGHIJKLMNOPQRST',
        },
        list: ['AIzaSyA0123456789012345678901234'],
      }),
    );
    expect(out).not.toMatch(/whatever|asha@|ya29\.abc|ABCDEFGHIJ|AIzaSyA0/);
    expect(out).toContain('[redacted]');
    expect(out).toContain('<email>');
  });
  it('print one JSON line', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    log('error', 'API /x', 'boom for me@x.io');
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({ level: 'error', scope: 'API /x', msg: 'boom for <email>' });
    spy.mockRestore();
  });
  it('audit never throws, and never stores a secret', async () => {
    const { db, log: q } = fakeDb(() => ({ error: { code: 'PGRST205', message: 'missing' } }));
    await expect(
      audit(db, 'ua', 'ai_key.save', 'ua', { provider: 'gemini', key: 'AIzaSy-secret' }),
    ).resolves.toBeUndefined();
    expect(JSON.stringify(q[0].calls)).not.toContain('AIzaSy-secret');
  });
});
