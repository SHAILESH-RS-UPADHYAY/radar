import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { claimLegacyProfile, verifiedPrimaryEmail, type ClerkUserLike } from './legacy-claim';

const user = (status: string, primary = 'e1'): ClerkUserLike => ({
  id: 'user_new',
  primaryEmailAddressId: primary,
  emailAddresses: [
    { id: 'e0', emailAddress: 'other@x.com', verification: { status: 'verified' } },
    { id: 'e1', emailAddress: 'me@x.com', verification: { status } },
  ],
});

const db = (data: unknown, error: { message: string } | null = null) => {
  const rpc = vi.fn().mockResolvedValue({ data, error });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
};

describe('verifiedPrimaryEmail', () => {
  it('returns the primary email when verified', () => expect(verifiedPrimaryEmail(user('verified'))).toBe('me@x.com'));
  it('ignores an unverified primary even if another address is verified', () =>
    expect(verifiedPrimaryEmail(user('unverified'))).toBeNull());
  it('returns null with no primary', () => expect(verifiedPrimaryEmail(user('verified', 'missing'))).toBeNull());
});

describe('claimLegacyProfile', () => {
  it('match: claims with the new id and exact verified email', async () => {
    const { client, rpc } = db('claimed');
    expect(await claimLegacyProfile(client, user('verified'))).toBe('claimed');
    expect(rpc).toHaveBeenCalledWith('claim_legacy_profile', { p_new: 'user_new', p_email: 'me@x.com' });
  });
  it('no match', async () =>
    expect(await claimLegacyProfile(db('no_match').client, user('verified'))).toBe('no_match'));
  it('unverified email never reaches the database', async () => {
    const { client, rpc } = db('claimed');
    expect(await claimLegacyProfile(client, user('unverified'))).toBe('unverified');
    expect(rpc).not.toHaveBeenCalled();
  });
  it('already claimed', async () =>
    expect(await claimLegacyProfile(db('already_claimed').client, user('verified'))).toBe('already_claimed'));
  it('conflict', async () =>
    expect(await claimLegacyProfile(db('conflict').client, user('verified'))).toBe('conflict'));
  it('database error', async () =>
    expect(await claimLegacyProfile(db(null, { message: 'x' }).client, user('verified'))).toBe('error'));
});
