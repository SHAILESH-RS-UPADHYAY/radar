import { describe, expect, it } from 'vitest';
import { isOwner } from './answers';

describe('the owner', () => {
  it('is the admin email only, and nobody on the live site when it is unset', () => {
    expect(isOwner({ email: 'Me@X.io' }, 'me@x.io', true)).toBe(true);
    expect(isOwner({ email: 'other@x.io' }, 'me@x.io', true)).toBe(false);
    expect(isOwner({ email: 'other@x.io' }, undefined, true)).toBe(false);
    expect(isOwner({ email: 'other@x.io' }, undefined, false)).toBe(true);
  });
});
