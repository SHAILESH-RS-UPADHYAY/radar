// One line in the audit log (migration 044). Never throws and never blocks the change it records: before the
// migration, or if the write fails, the change still goes through and the server log says so.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isSchemaMissing } from '@/lib/supabase/errors';
import { log, redact } from '@/lib/log';

export async function audit(
  supabase: SupabaseClient,
  actor: string,
  action: string,
  target: string | null,
  details: Record<string, unknown> = {},
) {
  const { error } = await supabase
    .from('audit_log')
    .insert({ actor, action, target, details: redact(details) })
    .then(
      (r) => r,
      (e) => ({ error: e }),
    );
  if (error && !isSchemaMissing(error))
    log('warn', 'AUDIT', 'not written', { action, error: String(error.message ?? error) });
}
