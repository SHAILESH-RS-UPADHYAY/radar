import { describe, expect, it } from 'vitest';
import { closurePolicy, dueForScrape, staysClosed } from './scrape';

describe('closurePolicy', () => {
  const hours = (p: string) => closurePolicy(p).graceMs / 3600_000;
  it('closes a missing ATS job after two missed runs, windowed reads after a week', () => {
    expect(hours('greenhouse')).toBe(10);
    expect(closurePolicy('greenhouse').liveProofMs).toBeNull();
    expect(hours('workday')).toBe(7 * 24);
  });

  it('gives boards and alert emails days, and lets a recent link check keep them open', () => {
    expect(hours('jooble')).toBe(5 * 24);
    expect(hours('linkedin_email')).toBe(21 * 24);
    expect(closurePolicy('jooble').liveProofMs).toBe(2 * 24 * 3600_000);
  });
});

describe('dueForScrape', () => {
  const now = Date.parse('2026-10-09T12:00:00Z');
  const ago = (h: number) => new Date(now - h * 3600_000).toISOString();
  it('runs every feed every cycle, and quota-limited search APIs only once their interval has passed', () => {
    expect(dueForScrape({ ats_provider: 'greenhouse', last_scraped_at: ago(1) }, now)).toBe(true);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: ago(6) }, now)).toBe(false);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: ago(12) }, now)).toBe(true);
    expect(dueForScrape({ ats_provider: 'jooble', last_scraped_at: null }, now)).toBe(true);
  });
});

describe('staysClosed', () => {
  it('keeps a posting RADAR found closed shut while its source lists the same text', () => {
    expect(staysClosed({ hash: 'a', closedAt: '2026-12-08T10:00:00Z' }, 'a')).toBe(true);
  });
  it('opens a re-post (changed text), and anything RADAR never saw closed', () => {
    expect(staysClosed({ hash: 'a', closedAt: '2026-12-08T10:00:00Z' }, 'b')).toBe(false);
    expect(staysClosed({ hash: 'a', closedAt: null }, 'a')).toBe(false);
    expect(staysClosed(undefined, 'a')).toBe(false);
  });
});
