import { NextResponse, type NextRequest } from 'next/server';
import { flagFor } from '@/lib/user-flags';
import { createServerClient } from '@/lib/supabase/client';
import { auth } from '@clerk/nextjs/server';
import { authUrl, gmailConfig, GMAIL_STATE_COOKIE, signState } from '@/lib/integrations/gmail';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

// GET — send the signed-in user to Google's consent screen (read-only Gmail). The random state in an
// httpOnly cookie (signed, carrying the user) is checked on the way back, so a forged callback cannot link someone else's inbox.
export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.redirect(SITE_URL + '/sign-in');
  const cfg = gmailConfig();
  if (!cfg) return NextResponse.redirect(SITE_URL + '/settings?gmail=not-configured#gmail');

  const state = signState(cfg.tokenKey, userId);
  // ?write=1 (CONNECT DRAFTS): also ask to write drafts and tentative events, only with the mail_drafts flag.
  const write =
    req.nextUrl.searchParams.get('write') === '1' && (await flagFor(createServerClient(), userId, 'mail_drafts'));
  const res = NextResponse.redirect(authUrl(cfg, state, write));
  res.cookies.set(GMAIL_STATE_COOKIE, state, {
    httpOnly: true,
    secure: SITE_URL.startsWith('https://'),
    sameSite: 'lax',
    path: '/api/gmail',
    maxAge: 600,
  });
  return res;
}
