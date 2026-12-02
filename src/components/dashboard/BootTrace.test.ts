import { describe, expect, it } from 'vitest';
import { loaderFor } from './BootTrace';

describe('loaderFor', () => {
  it('opens with SCOPE, then BOOT LOG, SCOPE, GHOST CARDS, and round again', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(loaderFor)).toEqual([
      'scope',
      'log',
      'scope',
      'ghost',
      'scope',
      'log',
      'scope',
      'ghost',
    ]);
  });
});
