// /share?url=&text=&title= — where a job link shared from another app (or the Assist bookmarklet) lands. It opens
// the Assist view for your match on that job, or says the job is not in RADAR yet.
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import { createServerClient } from '@/lib/supabase/client';
import { sharedLink } from '@/lib/apply/shared-link';

export const dynamic = 'force-dynamic';

export default async function Share({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { userId } = await auth();
  const q = await searchParams;
  const link = sharedLink(q.url, q.text, q.title);
  if (userId && link) {
    const like = link.replace(/[%_\\]/g, (c) => '\\' + c) + '%';
    const supabase = createServerClient();
    for (const column of ['apply_url', 'resolved_url']) {
      const { data } = await supabase
        .from('match_scores')
        .select('id, jobs!inner(id)')
        .eq('user_id', userId)
        .ilike(`jobs.${column}`, like)
        .limit(1);
      if (data?.[0]) redirect('/assist/' + data[0].id);
    }
  }
  return (
    <main className="mx-auto max-w-xl space-y-4 px-4 py-10 font-mono text-sm text-dim">
      <h1 className="text-xl font-bold text-white">Not in RADAR yet</h1>
      <p className="[overflow-wrap:anywhere]">
        {link ? `RADAR has no match for ${link}.` : 'The shared text had no link in it.'} Jobs reach RADAR from its
        sources; once this one is scored for you, sharing it again opens its answers.
      </p>
      <Link href="/dashboard" className="text-phosphor underline">
        Open the dashboard
      </Link>
    </main>
  );
}
