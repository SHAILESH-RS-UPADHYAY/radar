// One row of the outreach log. PATCH changes it, for you and your tools; DELETE is yours alone, in the browser.
import { NextResponse, type NextRequest } from 'next/server';
import { readBody } from '@/lib/api';
import { fail, forOutreachUser } from '@/lib/outreach/agent-key';
import { EntryPatch } from '@/lib/outreach/entry';
import { deleteEntry, patchEntry } from '@/lib/outreach/store';
import { isUuid } from '@/lib/validate';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Context) {
  return forOutreachUser(req, async ({ userId }, supabase) => {
    const { id } = await params;
    if (!isUuid(id)) return fail('Not found', 404);
    const { data, bad } = await readBody(req, EntryPatch);
    if (bad) return bad;
    const r = await patchEntry(supabase, userId, id, data);
    if (!r) return fail('Not found', 404);
    if (r.error) return fail(r.error, 400);
    if (r.clash !== undefined) return fail('Another row already holds this one.', 409, { entry: r.clash });
    return NextResponse.json({ entry: r.entry });
  });
}

export async function DELETE(req: NextRequest, { params }: Context) {
  return forOutreachUser(req, async ({ userId, via }, supabase) => {
    if (via === 'key') return fail('An agent key cannot delete. Set the status to closed instead.', 403);
    const { id } = await params;
    if (!isUuid(id) || !(await deleteEntry(supabase, userId, id))) return fail('Not found', 404);
    return NextResponse.json({ ok: true });
  });
}
