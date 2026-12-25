// Asked before every act: was this person, address, job or company reached already?
import { NextResponse, type NextRequest } from 'next/server';
import { fail, forOutreachUser } from '@/lib/outreach/agent-key';
import { ASKED, checkEntries, type By } from '@/lib/outreach/store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return forOutreachUser(req, async ({ userId }, supabase) => {
    const asked: Partial<Record<By, string>> = {};
    for (const by of Object.keys(ASKED) as By[]) {
      const raw = req.nextUrl.searchParams.get(by)?.trim();
      if (!raw) continue;
      const key = raw.length <= 1000 && ASKED[by](raw);
      // Never "nothing found" for something that was not looked up.
      if (!key) return fail(`${by}: that cannot be read. Give a full link, or a plain email address.`, 400);
      asked[by] = key;
    }
    if (!Object.keys(asked).length) return fail('Give at least one of: profile, email, job, company.', 400);
    return NextResponse.json(await checkEntries(supabase, userId, asked));
  });
}
