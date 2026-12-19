import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { tokenUser } from './shani-token';

const token = 'a'.repeat(20) + 'b'.repeat(24);
const hash = createHash('sha256').update(token).digest('hex');

describe('tokenUser', () => {
  it('gives the configured user for the right token', () => {
    expect(tokenUser('Bearer ' + token, hash, 'user_1')).toBe('user_1');
    expect(tokenUser('Bearer ' + token, hash.toUpperCase(), 'user_1')).toBe('user_1');
  });

  it('refuses a wrong, short or missing token', () => {
    expect(tokenUser('Bearer ' + token + 'x', hash, 'user_1')).toBeNull();
    expect(tokenUser('Bearer short', createHash('sha256').update('short').digest('hex'), 'user_1')).toBeNull();
    expect(tokenUser(token, hash, 'user_1')).toBeNull();
    expect(tokenUser(null, hash, 'user_1')).toBeNull();
  });

  it('stays off until both variables are set, and rejects a malformed hash', () => {
    expect(tokenUser('Bearer ' + token, null, 'user_1')).toBeNull();
    expect(tokenUser('Bearer ' + token, hash, null)).toBeNull();
    expect(tokenUser('Bearer ' + token, 'not-a-hash', 'user_1')).toBeNull();
  });
});
