import { describe, expect, it } from 'vitest';
import { calibrate, JD_CHARS, jobText, resumeShift } from './embeddings';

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
