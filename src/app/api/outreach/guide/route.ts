// The agent guide as plain text. Public: it holds the rules, no data.
import { GUIDE } from '@/lib/outreach/guide';

export const dynamic = 'force-static';

export const GET = () => new Response(GUIDE, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
