// Features that ship switched off. A push to main goes live, so a new feature stays hidden until its migration is
// applied and its name is in RADAR_FLAGS on the server ("jsearch,scout", or "all").
export const FLAGS = [
  'jsearch',
  'ai_feeds',
  'more_sources',
  'board_import',
  'plans',
  'byo_keys',
  'answer_memory',
  'scout',
  'mail_drafts',
] as const;
export type Flag = (typeof FLAGS)[number];

/** The name people see where it differs from the flag's key. Recon is the product name; scout stays the internal name
 * so live DB, flags and the server worker don't change. */
export const FLAG_LABEL: Partial<Record<Flag, string>> = { scout: 'Recon' };

export function flagOn(flag: Flag): boolean {
  const on = (process.env.RADAR_FLAGS || '').split(',').map((s) => s.trim().toLowerCase());
  return on.includes('all') || on.includes(flag);
}
