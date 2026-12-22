// GET ?id= : the models one of your saved keys can use, for the picker in Settings > AI keys. The key is opened here, on
// the server, and only model names go back.
import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { modelsOf } from '@/lib/ai/check';
import { keysReady, openKey, savedKeys } from '@/lib/ai/keys';
import { engineOf } from '@/lib/ai/route';
import { TailorError } from '@/lib/ai/tailor';
import { serverError } from '@/lib/api';
import { rateLimited } from '@/lib/guard';
import { flagFor } from '@/lib/user-flags';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const supabase = createServerClient();
  if (!(await flagFor(supabase, userId, 'byo_keys')) || !keysReady())
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (rateLimited(userId + ':ai-models', 20))
    return NextResponse.json({ error: 'Too many tries. Wait a minute.' }, { status: 429 });
  const { rows, error } = await savedKeys(supabase, userId);
  if (error) return serverError('API /ai-keys/models', error);
  const row = rows.find((r) => r.id === req.nextUrl.searchParams.get('id'));
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    return NextResponse.json({ models: await modelsOf(engineOf({ ...row, key: openKey(row.key_enc) })) });
  } catch (err) {
    if (err instanceof TailorError) return NextResponse.json({ error: err.message }, { status: 400 });
    return serverError('API /ai-keys/models', err);
  }
}
