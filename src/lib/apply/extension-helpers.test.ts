import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// The extension's own helpers (extension/preflight.js), run as the extension runs them.
type Clock = {
  left: (t?: number) => number;
  held: () => boolean;
  hold: (t?: number) => void;
  resume: (t?: number) => void;
};
type Helpers = {
  localPhone: (p: string) => string;
  namesPlace: (option: string, city: string) => boolean;
  matchingChoices: (options: string[], values: string[]) => string[];
  fileName: (name: string, kind: 'resume' | 'cover') => string;
  fuseClock: (ms: number, now?: number) => Clock;
};
let h: Helpers;
beforeAll(() => {
  new Function(readFileSync(path.join(process.cwd(), 'extension/preflight.js'), 'utf8'))();
  h = (globalThis as unknown as { radarPreflight: Helpers }).radarPreflight;
});

describe('phone beside a country-code picker', () => {
  it('drops the code', () => {
    expect(h.localPhone('+919792263924')).toBe('9792263924');
    expect(h.localPhone('+91 97922 63924')).toBe('9792263924');
    expect(h.localPhone('919792263924')).toBe('9792263924');
    expect(h.localPhone('9792263924')).toBe('9792263924');
  });
});

describe('city picker', () => {
  it('takes a suggestion naming the city as a whole word', () => {
    expect(h.namesPlace('Chandigarh, Chandigarh, India', 'Chandigarh, India')).toBe(true);
    expect(h.namesPlace('Chandigarh University', 'Chandigarh')).toBe(true);
    expect(h.namesPlace('Chandigarhpur', 'Chandigarh')).toBe(false);
    expect(h.namesPlace('New York', 'Chandigarh, India')).toBe(false);
  });
});

describe('checkbox groups', () => {
  it('ticks only the skills that are named', () => {
    const options = ['React', 'Node.js / Express', 'Go', 'Google Cloud', 'Python', 'Kubernetes'];
    expect(h.matchingChoices(options, ['React.js', 'Node.js', 'Python', 'GCP'])).toEqual([
      'React',
      'Node.js / Express',
      'Python',
    ]);
    expect(h.matchingChoices(options, ['Google'])).toEqual(['Google Cloud']);
  });
});

describe('file names', () => {
  it('has no stray spaces', () => {
    expect(h.fileName('Shailesh Upadhyay', 'resume')).toBe('Shailesh_Upadhyay_Resume.pdf');
    expect(h.fileName(' Shailesh  Upadhyay ', 'cover')).toBe('Shailesh_Upadhyay_Cover_Letter.pdf');
  });
});

describe('fuse clock', () => {
  it('runs on wall-clock time and stops only on hold', () => {
    const c = h.fuseClock(60_000, 0);
    expect(c.left(10_000)).toBe(50_000); // a hidden tab that ticked once still sees the true time
    c.hold(20_000);
    expect(c.left(45_000)).toBe(40_000);
    c.resume(45_000);
    expect(c.left(55_000)).toBe(30_000);
    expect(c.left(200_000)).toBe(0);
  });
});
