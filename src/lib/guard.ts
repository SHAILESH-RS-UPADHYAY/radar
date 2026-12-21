// One check before a counted or costly action: a short-window rate limit, then the plan's daily allowance (canUse).
import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/client';
import { canUse, type Action } from '@/lib/plans';

// ponytail: in-memory, per process. RADAR runs as one process on one server; move to the database if that changes.
const hits = new Map<string, number[]>();

/** At most `max` calls per `windowMs` for one key. Pure apart from the map. */
export function rateLimited(key: string, max: number, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return (hits.set(key, recent), true);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) hits.clear();
  return false;
}

/** null when the action may go ahead; otherwise the 429 to send. */
export async function guard(userId: string, action: Action, perMinute = 20): Promise<NextResponse | null> {
  if (rateLimited(userId + ':' + action, perMinute))
    return NextResponse.json({ error: 'Too many requests. Wait a minute and try again.' }, { status: 429 });
  try {
    const v = await canUse(createServerClient(), userId, action);
    if (!v.ok)
      return NextResponse.json(
        {
          error: `Today's ${action === 'fill' ? 'form fills' : 'AI calls'} on the ${v.plan} plan are used up (${v.limit} a day).`,
          plan: v.plan,
          left: 0,
        },
        { status: 429 },
      );
  } catch (e) {
    // The meter being down never stops your work: the action goes ahead and the error is logged.
    console.error('[GUARD]', (e as Error).message);
  }
  return null;
}
