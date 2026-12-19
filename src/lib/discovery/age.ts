// Discovery's posting age window (owner, 2026-12-20): a per-user setting, 14 days unless changed (migration 031).
export const AGE_DAYS = [7, 14, 30, 60, 120] as const;
export const DEFAULT_AGE_DAYS = 14;
/** The saved posting age window, or the default when it is missing or not one of the options. */
export const ageDays = (v: unknown) => (AGE_DAYS.includes(v as never) ? (v as number) : DEFAULT_AGE_DAYS);
