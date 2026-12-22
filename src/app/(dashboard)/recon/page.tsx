// /recon: Recon's inbox. The header's last run and tailored count are read here; the jobs come from /api/scout/inbox.
import type { Metadata } from 'next';
import { auth } from '@clerk/nextjs/server';
import { ReconInbox } from '@/components/recon/ReconInbox';
import { reconHeader } from '@/lib/scout/view';
import { createServerClient } from '@/lib/supabase/client';

export const metadata: Metadata = { title: 'Recon inbox' };
export const dynamic = 'force-dynamic';

export default async function Page() {
  const { userId } = await auth();
  // Without a session the inbox says so itself; the header then has nothing to show.
  const header = userId ? await reconHeader(createServerClient(), userId) : { lastRun: null, tailored: null };
  return <ReconInbox {...header} />;
}
