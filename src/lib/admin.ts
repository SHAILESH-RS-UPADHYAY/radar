// The owner's admin pages: open only to the verified Clerk email in RADAR_ADMIN_EMAIL. Unset, nobody is admin.
import { currentUser } from '@clerk/nextjs/server';
import { verifiedPrimaryEmail } from '@/lib/auth/legacy-claim';

/** Whether this email is the admin's. Pure. */
export function isAdminEmail(email: string | null | undefined, admin = process.env.RADAR_ADMIN_EMAIL) {
  const want = (admin || '').trim().toLowerCase();
  return !!want && !!email && email.trim().toLowerCase() === want;
}

/** Whether the signed-in user is the admin (their primary email, verified by Clerk). */
export async function isAdmin(): Promise<boolean> {
  if (!process.env.RADAR_ADMIN_EMAIL) return false;
  const me = await currentUser();
  return !!me && isAdminEmail(verifiedPrimaryEmail(me));
}
