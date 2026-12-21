/** Whether this email is the admin's (RADAR_ADMIN_EMAIL). Unset: nobody is admin. Pure. */
export function isAdminEmail(email: string | null | undefined, admin = process.env.RADAR_ADMIN_EMAIL) {
  const want = (admin || '').trim().toLowerCase();
  return !!want && !!email && email.trim().toLowerCase() === want;
}
