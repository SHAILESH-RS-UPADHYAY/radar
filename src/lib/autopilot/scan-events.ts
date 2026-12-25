// What a scan reports while it runs (POST /api/match?stream=1 sends one JSON event per line).
// Shared by the match pipeline and the SCAN://LIVE console, so no server-only imports here.

import type { KeyCode } from '@/lib/ai/providers';

export interface ScanTop {
  company: string;
  title: string;
  score: number;
}

/** A scanned role held back because you applied to it already. */
export interface ScanHeld extends ScanTop {
  appliedAt: string | null;
  /** Found in Gmail (you applied on another site), not sent by RADAR. */
  gmail: boolean;
  stage: string | null;
}

export type ScanEvent =
  /** Gmail, read alongside the scan when its last read is over an hour old (`minutes` ago otherwise), before the dedup. */
  | { stage: 'inbox'; linked: boolean; minutes: number | null; mails: number; found: number; error?: string }
  | { stage: 'retire'; closed: number }
  | { stage: 'profile'; skills: number; roles: number; cities: number }
  /** `keywords`: no Gemini key for a resume vector, so jobs are matched by title and skills. */
  | { stage: 'vector'; cached: boolean; dims: number; keywords?: boolean }
  /** The closest jobs by meaning; `sims` is a sample (best first) the console plots as blips. */
  | { stage: 'search'; candidates: number; min: number; max: number; sims: number[] }
  | { stage: 'load'; jobs: number; dream: number }
  /** `scores` line up with the `sims` sample; bands are 80+, 50–79, below 50. */
  | { stage: 'score'; scored: number; bar: number; bands: [number, number, number]; scores: number[]; top: ScanTop[] }
  /** Your applications (`gmail` of them found in Gmail, `rejected` closed) and the scanned roles they hold back. */
  | { stage: 'applied'; apps: number; gmail: number; rejected: number; held: number; roles: ScanHeld[] }
  | { stage: 'gate'; strong: number; waiting: number; closed: number }
  | { stage: 'vault'; vaulted: number }
  | { stage: 'done'; total: number; vaulted: number; retired: number; message?: string }
  /** `code`: the account's AI keys are the reason. */
  | { stage: 'error'; error: string; status: number; code?: KeyCode };

export type ScanStage = Exclude<ScanEvent['stage'], 'done' | 'error'>;

/** The pipeline as the console draws it, in order. */
export const SCAN_STAGES: { stage: ScanStage; label: string; call: string }[] = [
  { stage: 'retire', label: 'RETIRE://CLOSED', call: 'supabase.match_scores ⟵ jobs.is_active = false' },
  { stage: 'profile', label: 'PROFILE://LOAD', call: 'supabase.user_profiles.select(skills, roles, cities)' },
  { stage: 'vector', label: 'VECTOR://RESUME', call: 'gemini.embed(gemini-embedding-001)' },
  { stage: 'search', label: 'PGVECTOR://ALL-JOBS', call: 'rpc(job_similarities, resume)' },
  { stage: 'load', label: 'SUPABASE://JOBS', call: 'jobs.select(…).in(ids).eq(is_active, true)' },
  { stage: 'score', label: 'SCORE://MATRIX', call: '0.6·meaning + 0.4·skills ± role, seniority, place, freshness' },
  // Read alongside the scan from its start; drawn here, where the scan waits for it.
  { stage: 'inbox', label: 'GMAIL://INBOX', call: 'gmail.messages ⟵ receipts and replies since the last read' },
  {
    stage: 'applied',
    label: 'APPLIED://DEDUP',
    call: 'every application (RADAR + Gmail, rejected too) ⟷ scanned roles',
  },
  { stage: 'gate', label: 'GATE://VERIFY', call: 'open the apply links of board jobs before they enter' },
  { stage: 'vault', label: 'VAULT://COMMIT', call: "match_scores.status ⟵ 'saved'" },
];
