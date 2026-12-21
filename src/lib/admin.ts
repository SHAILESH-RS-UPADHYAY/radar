// The owner's admin pages: open only to the verified Clerk email in RADAR_ADMIN_EMAIL. Unset, nobody is admin.
import { currentUser } from '@clerk/nextjs/server';
import { verifiedPrimaryEmail } from '@/lib/auth/legacy-claim';

export { isAdminEmail } from './admin-email';
import { isAdminEmail } from './admin-email';

/** Whether the signed-in user is the admin (their primary email, verified by Clerk). */
export async function isAdmin(): Promise<boolean> {
  if (!process.env.RADAR_ADMIN_EMAIL) return false;
  const me = await currentUser();
  return !!me && isAdminEmail(verifiedPrimaryEmail(me));
}
