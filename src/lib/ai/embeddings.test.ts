import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calibrate,
  embedGemini,
  embedQueries,
  EmbedQuotaError,
  JD_CHARS,
  jobText,
  resumeShift,
  similarityAll,
} from './embeddings';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createServerClient: () => ({ rpc }) }));
const page = (ids: string[], sims: number[], pages: number) => ({ data: [{ ids, sims, pages }], error: null });

describe('embedGemini', () => {
  // Google's 429, with the wait it names: seconds when the minute's tokens are used, hours when the free tier's 1,000
  // requests of the day are ("retryDelay": "60017s", read from its answer on 2026-12-23).
  const spent = (retryDelay: string) => {
    const details = [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }];
    return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details } }), {
      status: 429,
    });
  };
  const vectors = (n: number) =>
    new Response(JSON.stringify({ embeddings: Array.from({ length: n }, () => ({ values: [0.1, 0.2] })) }));
  const google = vi.fn<typeof fetch>();
  /** How the call stands after this much more time. */
  const after = async (call: Promise<unknown>, ms: number) => {
    const ended = call.then(
      () => 'answered',
      (e: Error) => e,
    );
    await vi.advanceTimersByTimeAsync(ms);
    return Promise.race([ended, Promise.resolve('still waiting')]);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('GEMINI_API_KEY', 'a-test-key');
    vi.stubGlobal('fetch', google.mockReset());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('waits out the minute’s quota and asks again', async () => {
    google.mockResolvedValueOnce(spent('23s')).mockResolvedValueOnce(vectors(1));
    const call = embedGemini(['Notice period'], 'RETRIEVAL_QUERY');
    expect(await after(call, 23_000)).toBe('still waiting');
    expect(await after(call, 2_000)).toBe('answered');
    expect(google).toHaveBeenCalledTimes(2);
  });

  it('stops at once when the day’s quota is spent: Google names hours, and no retry in a minute passes', async () => {
    google.mockImplementation(async () => spent('60017s'));
    const ended = await after(embedGemini(['Notice period'], 'RETRIEVAL_QUERY'), 1_000);
    expect(ended).toBeInstanceOf(EmbedQuotaError);
    expect((ended as Error).message).toContain('for today is spent');
    expect(google).toHaveBeenCalledTimes(1);
  });

  it('for a page that is waiting: one request for all its texts, and no wait for any quota', async () => {
    google.mockResolvedValueOnce(vectors(2));
    expect(await embedQueries(['Notice  period\n', 'Which city do you live in?'])).toHaveLength(2);
    const sent = JSON.parse(String(google.mock.calls[0][1]?.body)) as { requests: { content: object }[] };
    expect(sent.requests.map((r) => r.content)).toEqual([
      { parts: [{ text: 'Notice period' }] },
      { parts: [{ text: 'Which city do you live in?' }] },
    ]);
    google.mockResolvedValueOnce(spent('23s'));
    expect(await after(embedQueries(['Notice period']), 0)).toBeInstanceOf(EmbedQuotaError);
    expect(google).toHaveBeenCalledTimes(2);
  });

  it('gives a request that hangs its time and no more', async () => {
    vi.useRealTimers();
    google.mockImplementation(
      (_url, init) => new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason))),
    );
    await expect(embedQueries(['Notice period'], 30)).rejects.toThrow(/timeout|aborted/i);
  });
});

describe('similarityAll', () => {
  it('reads one range of pages after another until the table ends, also when it grew during the scan', async () => {
    rpc.mockReset();
    rpc
      .mockResolvedValueOnce(page(['a'], [0.5], 600))
      .mockResolvedValueOnce(page(['b', 'a'], [0.6, 0.7], 1200))
      .mockResolvedValueOnce(page([], [], 1200));
    expect([...(await similarityAll([0.1, 0.2]))]).toEqual([
      ['a', 0.7],
      ['b', 0.6],
    ]);
    expect(rpc.mock.calls.map(([, a]) => [a.from_page, a.to_page])).toEqual([
      [0, 500],
      [500, 1000],
      [1000, 1500],
    ]);
  });

  it('makes one call for an empty table, and a failed call fails the scan', async () => {
    rpc.mockReset();
    rpc.mockResolvedValueOnce(page([], [], 0));
    expect((await similarityAll([0.1])).size).toBe(0);
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'canceling statement due to statement timeout' } });
    await expect(similarityAll([0.1])).rejects.toThrow('job_similarities failed: canceling statement');
  });
});

describe('calibrate', () => {
  it("maps Gemini's similarity band onto the score formula's", () => {
    expect(calibrate(0.59)).toBeCloseTo(0.32);
    expect(calibrate(0.76)).toBeCloseTo(0.64);
    expect(calibrate(0.675)).toBeCloseTo(0.48);
  });
  it('moves a resume by its own shift first', () => {
    expect(calibrate(0.568, 0.022)).toBeCloseTo(0.32);
  });
});

describe('resumeShift', () => {
  const around = (median: number) => Array.from({ length: 1001 }, (_, i) => median + (i - 500) * 0.0001);
  it('is zero for a resume that sits where the band was fitted', () => {
    expect(resumeShift(around(0.612))).toBeCloseTo(0);
  });
  it('lifts a resume whose similarities all sit lower, by the gap between the medians', () => {
    expect(resumeShift(around(0.59))).toBeCloseTo(0.022);
  });
  it('stops at 0.03 either way: a resume from another field is far from the jobs for a real reason', () => {
    expect(resumeShift(around(0.528))).toBeCloseTo(0.03);
    expect(resumeShift(around(0.7))).toBeCloseTo(-0.03);
  });
  it('says nothing from a handful of jobs', () => {
    expect(resumeShift([0.4, 0.5, 0.45])).toBe(0);
  });
});

describe('jobText', () => {
  const job = { title: 'Engineer', company_name: 'Acme', skills: [], location: null, description: 'x'.repeat(10_000) };
  it('cuts the JD at 8,000 characters', () => {
    expect(jobText(job).length).toBe('Engineer | Acme | '.length + JD_CHARS);
    expect(JD_CHARS).toBe(8000);
  });
});
