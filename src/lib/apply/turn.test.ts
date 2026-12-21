import { expect, it, vi } from 'vitest';
import { oneByOne } from './turn';

it('opens one at a time with a gap, and a job that fails or opens nothing does not hold the next one', async () => {
  vi.useFakeTimers();
  const ran: string[] = [];
  const inTurn = oneByOne(800);
  void inTurn(async () => !!ran.push('a'));
  void inTurn(async () => {
    ran.push('b');
    throw new Error('no tab');
  });
  void inTurn(async () => !ran.push('c'));
  void inTurn(async () => !!ran.push('d'));
  await vi.advanceTimersByTimeAsync(0);
  expect(ran).toEqual(['a']);
  await vi.advanceTimersByTimeAsync(800);
  expect(ran).toEqual(['a', 'b', 'c', 'd']);
  vi.useRealTimers();
});
