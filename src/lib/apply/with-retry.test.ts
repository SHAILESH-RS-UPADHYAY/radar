import { expect, it, vi } from 'vitest';
import { withRetry } from './client';

it('cancels a try that ran out of time before the retry starts', async () => {
  vi.useFakeTimers();
  const signals: AbortSignal[] = [];
  const run = (signal: AbortSignal) => (signals.push(signal), new Promise<string>(() => {}));
  const done = withRetry(run, 1000, 'answering').catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(1000);
  expect(signals).toHaveLength(2);
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await done).toBe('answering took over 1 s');
  vi.useRealTimers();
});
