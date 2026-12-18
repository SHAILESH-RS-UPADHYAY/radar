import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import {
  getMessage,
  gmailConfig,
  messageBodies,
  messageHeader,
  openInbox,
  searchMessages,
} from '@/lib/integrations/gmail';
import { CODE_QUERY, extractSecurityCode } from '@/lib/apply/security-code';

export const dynamic = 'force-dynamic';

// GET ?since=<ms> — the newest security / verification code emailed to you since a form asked for it (your Gmail,
// read-only, the access you already gave RADAR). The extension types it into the form that asked. { code: null }
// until it arrives; the extension asks again for a couple of minutes.
export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const since = Number(req.nextUrl.searchParams.get('since')) || Date.now() - 10 * 60_000;
  const cfg = gmailConfig();
  if (!cfg) return NextResponse.json({ code: null, error: 'Gmail is not configured' });
  const supabase = createServerClient();
  const { data: link } = await supabase
    .from('gmail_links')
    .select('user_id, refresh_token_enc, connected_at, last_error')
    .eq('user_id', userId)
    .maybeSingle();
  if (!link) return NextResponse.json({ code: null, error: 'Gmail is not connected' });

  try {
    const token = await openInbox(supabase, cfg, link);
    for (const id of await searchMessages(token, CODE_QUERY, 5)) {
      const msg = await getMessage(token, id);
      // A minute of slack for clock drift; older mail is an earlier application's code.
      if (Number(msg.internalDate || 0) < since - 60_000) continue;
      const { html, text } = messageBodies(msg.payload);
      const code = extractSecurityCode(messageHeader(msg, 'subject'), text || html);
      if (code) return NextResponse.json({ code });
    }
    return NextResponse.json({ code: null });
  } catch (err) {
    console.warn('[SECURITY-CODE] Gmail read failed:', (err as Error).message);
    return NextResponse.json({ code: null, error: 'Could not read Gmail' });
  }
}
