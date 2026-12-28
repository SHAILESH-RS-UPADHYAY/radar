import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCAN_HOURS, SENDS_ITSELF, VECTOR_DIMS } from './site';

const read = (path: string) => readFileSync(path, 'utf8');

// The pages said "every 6 hours", "1024-d" and "you always press Submit yourself" for weeks after all three had changed.
describe('what the pages say about RADAR is what the code does', () => {
  it('scans as often as the crontab in the README', () => {
    const hours = read('README.md')
      .match(/^ *30 ([\d,]+) \* \* \* +\/api\/cron$/m)![1]
      .split(',')
      .map(Number);
    expect(hours.map((h, i) => (h - hours.at(i - 1)! + 24) % 24)).toEqual(hours.map(() => SCAN_HOURS));
  });

  it('names the vector size the embedder asks for', () => {
    expect(read('src/lib/ai/embeddings.ts')).toContain(`outputDimensionality: ${VECTOR_DIMS},`);
  });

  it("names the seconds on HACK's clock", () => {
    const seconds = read('extension/fill.js').match(/const FUSE_SECONDS = (\d+);/)![1];
    expect(SENDS_ITSELF).toContain(`after ${seconds} seconds`);
  });
});
