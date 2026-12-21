import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import {
  exchangeCode,
  gmailConfig,
  gmailProfile,
  GMAIL_STATE_COOKIE,
  revokeToken,
  sealToken,
  verifyState,
} from '@/lib/integrations/gmail';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** Back to Settings with the outcome; the one-time state cookie is cleared either way. */
function back(outcome: string) {
  const res = NextResponse.redirect(SITE_URL + '/settings?gmail=' + outcome + '#gmail');
  res.cookies.set(GMAIL_STATE_COOKIE, '', { path: '/api/gmail', maxAge: 0 });
  return res;
}

// GET — Google returns here with ?code&state, or ?error when the user cancels.
export async function GET(req: NextRequest) {
  const cfg = gmailConfig();
  if (!cfg) return back('not-configured');

  const params = req.nextUrl.searchParams;
  const state = params.get('state');
  // The state must be the one /api/gmail/connect set in this browser, or the callback is forged.
  if (!state || state !== req.cookies.get(GMAIL_STATE_COOKIE)?.value) return back('state-mismatch');
  // Clerk's dev instance can drop the session on the way back from Google; the signed state still names the user.
  const stateUser = verifyState(cfg.tokenKey, state);
  const { userId: sessionUser } = await auth();
  if (!stateUser) return back(sessionUser ? 'state-mismatch' : 'signed-out');
  if (sessionUser && sessionUser !== stateUser) return back('state-mismatch');
  const userId = sessionUser ?? stateUser;
  if (params.get('error')) return back('denied');
  const code = params.get('code');
  if (!code) return back('failed');

  try {
    const tokens = await exchangeCode(cfg, code);
    // Without a refresh token RADAR could read the inbox only for the next hour, so the link is useless.
    if (!tokens.refresh_token) {
      await revokeToken(tokens.access_token!);
      return back('no-refresh-token');
    }
    const { emailAddress } = await gmailProfile(tokens.access_token!);
    const { error } = await createServerClient()
      .from('gmail_links')
      .upsert({
        user_id: userId,
        email: emailAddress,
        refresh_token_enc: sealToken(cfg, tokens.refresh_token),
        connected_at: new Date().toISOString(),
        // Read from the start: this may be another inbox, and nobody read this one's mail while its link was dead.
        last_synced_at: null,
        last_error: null,
      });
    if (error) {
      await revokeToken(tokens.refresh_token);
      console.error('[GMAIL] saving link failed:', error.message);
      return back(isSchemaMissing(error) ? 'needs-migration' : 'failed');
    }
    // Which scopes this grant holds (migration 043): drafts and calendar holds need the write ones.
    if (tokens.scope) {
      const { error: e } = await createServerClient()
        .from('gmail_links')
        .update({ scopes: tokens.scope.split(' ') })
        .eq('user_id', userId);
      if (e && !isSchemaMissing(e)) console.error('[GMAIL] scopes not kept:', e.message);
    }
    if (tokens.refresh_token_expires_in)
      console.warn('[GMAIL]', userId, 'Google ends this link in', tokens.refresh_token_expires_in, 'seconds');
    return back('connected');
  } catch (err) {
    console.error('[GMAIL] callback failed:', err instanceof Error ? err.message : err);
    return back('failed');
  }
}
