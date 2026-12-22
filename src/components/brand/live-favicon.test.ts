import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { whileWatched } from './LiveFavicon';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const setup = ({ hidden = false, matches = true } = {}) => {
  const page = Object.assign(new EventTarget(), { hidden });
  const allowed = Object.assign(new EventTarget(), { matches });
  const tick = vi.fn();
  const rest = vi.fn();
  const stop = whileWatched(page, allowed, 100, tick, rest);
  const show = (on: boolean) => ((page.hidden = !on), page.dispatchEvent(new Event('visibilitychange')));
  const allow = (on: boolean) => ((allowed.matches = on), allowed.dispatchEvent(new Event('change')));
  return { tick, rest, stop, show, allow };
};

it('ticks ten times a second on a visible page', () => {
  const { tick, rest } = setup();
  vi.advanceTimersByTime(1000);
  expect(tick).toHaveBeenCalledTimes(10);
  expect(rest).not.toHaveBeenCalled();
});

it('stops while the page is hidden and goes on when it is back', () => {
  const { tick, rest, show } = setup();
  vi.advanceTimersByTime(300);
  show(false);
  vi.advanceTimersByTime(5000);
  expect(tick).toHaveBeenCalledTimes(3);
  expect(rest).toHaveBeenCalledTimes(1);
  show(true);
  show(true);
  vi.advanceTimersByTime(200);
  expect(tick).toHaveBeenCalledTimes(5);
});

it('never runs with reduced motion, not even after the page was away', () => {
  const { tick, rest, show, allow } = setup({ matches: false });
  show(false);
  show(true);
  vi.advanceTimersByTime(5000);
  expect(tick).not.toHaveBeenCalled();
  expect(rest).not.toHaveBeenCalled();
  allow(true);
  vi.advanceTimersByTime(100);
  allow(false);
  vi.advanceTimersByTime(5000);
  expect(tick).toHaveBeenCalledTimes(1);
  expect(rest).toHaveBeenCalledTimes(1);
});

it('waits for a page that opens in the background, and leaves nothing running after the clean-up', () => {
  const { tick, rest, stop, show } = setup({ hidden: true });
  vi.advanceTimersByTime(1000);
  expect(tick).not.toHaveBeenCalled();
  show(true);
  vi.advanceTimersByTime(100);
  stop();
  show(false);
  show(true);
  vi.advanceTimersByTime(5000);
  expect(tick).toHaveBeenCalledTimes(1);
  expect(rest).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
