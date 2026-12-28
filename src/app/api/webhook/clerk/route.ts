import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhook } from '@clerk/nextjs/webhooks';
import { createServerClient } from '@/lib/supabase/client';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { orphanAlerts } from '@/lib/integrations/alert-owner';
import { serverError } from '@/lib/api';

// Clerk → Supabase user sync. Clerk retries failed deliveries for hours, so every branch is
// idempotent, and a 5xx is returned only when a retry could help.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let evt: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    evt = await verifyWebhook(req);
  } catch (error) {
    console.error('[WEBHOOK] Verification failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Webhook verification failed' }, { status: 400 });
  }

  const supabase = createServerClient();

  if (evt.type === 'user.created' || evt.type === 'user.updated') {
    const { id, email_addresses, first_name, last_name, phone_numbers, primary_email_address_id } = evt.data;
    // Only the verified primary address: the admin plan is granted by this email (RADAR_ADMIN_EMAIL).
    const primary = email_addresses?.find(
      (e) => e.id === primary_email_address_id && e.verification?.status === 'verified',
    );
    // Identity only. Preferences belong to onboarding, and a late retry must never reset them;
    // a brand-new row takes the table defaults for everything else.
    const { error } = await supabase.from('user_profiles').upsert(
      {
        id,
        email: primary?.email_address || null,
        phone: phone_numbers?.[0]?.phone_number || null,
        full_name: [first_name, last_name].filter(Boolean).join(' ') || null,
      },
      { onConflict: 'id' },
    );
    if (error) {
      console.error('[WEBHOOK]', evt.type, 'failed:', error.message);
      return serverError('API /webhook/clerk', error);
    }
    return NextResponse.json({ success: true });
  }

  if (evt.type === 'user.deleted') {
    // The Privacy page promises that nothing is left. Everything tied to the profile goes with it (ON DELETE CASCADE);
    // these name the account without such a tie.
    const id = evt.data.id;
    if (id) {
      const gone = [
        await supabase.from('user_profiles').delete().eq('id', id),
        ...(await Promise.all([
          supabase.from('usage_daily').delete().eq('user_id', id),
          supabase.from('audit_log').delete().eq('actor', id),
          supabase.from('audit_log').delete().eq('target', id),
          supabase.from('legacy_clerk_users').delete().eq('claimed_by', id),
          orphanAlerts(supabase, id),
        ])),
      ];
      const error = gone.map((r) => r.error).find((e) => e && !isSchemaMissing(e));
      if (error) {
        console.error('[WEBHOOK] user.deleted failed:', error.message);
        return serverError('API /webhook/clerk', error);
      }
    }
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ received: true });
}
