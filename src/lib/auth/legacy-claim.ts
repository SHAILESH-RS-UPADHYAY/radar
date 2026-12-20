import type { SupabaseClient } from '@supabase/supabase-js';

// Clerk dev → production gave every user a new id. On first production sign-in (no profile yet), a user whose
// VERIFIED primary email matches an old dev profile gets that profile and its rows moved to the new id, in one
// transaction (claim_legacy_profile, migration 034).

type EmailAddress = { id: string; emailAddress: string; verification: { status: string } | null };
export type ClerkUserLike = { id: string; primaryEmailAddressId: string | null; emailAddresses: EmailAddress[] };

export type ClaimResult = 'claimed' | 'no_match' | 'already_claimed' | 'conflict' | 'unverified' | 'error';

/** The primary email, only when Clerk has verified it. Pure. */
export function verifiedPrimaryEmail(user: ClerkUserLike): string | null {
  const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
  return primary?.verification?.status === 'verified' ? primary.emailAddress : null;
}

export async function claimLegacyProfile(supabase: SupabaseClient, user: ClerkUserLike): Promise<ClaimResult> {
  const email = verifiedPrimaryEmail(user);
  if (!email) return 'unverified';
  const { data, error } = await supabase.rpc('claim_legacy_profile', { p_new: user.id, p_email: email });
  if (error) {
    console.error('[CLAIM]', user.id, 'failed:', error.message);
    return 'error';
  }
  const result = data as ClaimResult;
  console.log('[CLAIM]', user.id, result);
  return result;
}
