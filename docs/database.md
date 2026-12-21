# Database

Postgres on Supabase. Migrations live in `supabase/migrations/` and are applied **in order** (001 → 035) in the
Supabase SQL editor. Every migration is safe to re-run. Never edit an applied migration; add a new numbered file.

| Migration  | Adds                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 001, 002   | Core tables, 1024-d vectors                                                                                                                                                           |
| 003        | All ATS/board providers, richer jobs, the server-side Vault (`match_scores.status`), `pipeline_runs`                                                                                  |
| 004        | Target roles (`user_profiles.current_role`)                                                                                                                                           |
| 005        | Jobicy / The Muse / Adzuna / Jooble, C2 · OPS stages, `tailored_resumes` (OVERCLOCK)                                                                                                  |
| 006        | Resume version on applications, `gmail_links`, `ops_events`                                                                                                                           |
| 007        | Teamtailor, discovery queue (`discovered_companies`, `source_state`), `jobs.verified_at`, Vault default 80, auto-OVERCLOCK settings                                                   |
| 008        | `user_profiles.portfolio` (links and the projects you built)                                                                                                                          |
| 009        | Eightfold, We Work Remotely and Working Nomads providers; `user_profiles.application_kit` (answers forms ask for)                                                                     |
| 010        | ZERO-DAY: `user_profiles.autopilot` settings and the `apply_queue` table                                                                                                              |
| 011        | Hasjob, Indeed alert emails, JSearch and Google Jobs providers                                                                                                                        |
| 012        | LinkedIn and Welcome to the Jungle alert emails; `jobs.resolved_url`; `match_scores.retired_at/retired_from` (undo a retirement)                                                      |
| 013        | Job search moves into Postgres: the `vector` extension and the first vector columns                                                                                                   |
| 014        | Vectors from Gemini (`gemini-embedding-001`, 768-d)                                                                                                                                   |
| 015, 016   | COACH answers (`coach_notes`), then two more kinds                                                                                                                                    |
| 017 to 020 | Rippling, BambooHR, 4 Day Week, micro1, OpenTrain, iimjobs and Shine providers                                                                                                        |
| 021        | `job_vectors` (one 768-d `halfvec` per open job) and its functions; the older vector columns and functions are dropped                                                                |
| 022        | `retire_dead_boards()` corrected: a board that answers 404 for a week is retired and its company goes back to the discovery queue                                                     |
| 023        | `jobs.closed_at`: a posting whose own page said closed stays closed while a board still lists it                                                                                      |
| 024        | `user_profiles.master_resume`: the resume as structured data, the source OVERCLOCK tailors from                                                                                       |
| 025        | `match_scores.sent_answers`: what each application form held when it was sent (C2 · OPS, WHAT WAS SENT)                                                                               |
| 026        | A closing job loses its vector at once; `prune_closed_jobs(mode, …)` deletes closed jobs in no one's history, in batches                                                              |
| 027        | `job_similarities` reads `job_vectors` alone, a range of pages per call, so each call stays short                                                                                     |
| 028        | Index on `match_scores (user_id, status, score, id)`: Discovery pages through every match. Run its two statements one by one                                                          |
| 029        | HNSW index on `job_vectors`, NOT applied: it helps a top-k search only, and matching reads every vector                                                                               |
| 030        | `jobs_to_embed` walks a partial index on open jobs, newest first, and stops at its limit (it sorted every open job and timed out)                                                     |
| 031        | `user_profiles.posting_max_age_days`: how old a posting may be, per account                                                                                                           |
| 032        | `jobs.salary_period` (year, month or hour), set when a job is read                                                                                                                    |
| 033        | Backfill of `salary_period` for older rows (written, applied only on the owner's word)                                                                                                |
| 034        | `legacy_clerk_users` and `claim_legacy_profile`: rows of an old Clerk id move to the new one                                                                                          |
| 035        | Closed and reopened matches handled in one statement each (`retire_closed_matches`, `revive_reopened_matches`), the index the Vault read uses, and an index for jobs with an end date |

| Table                  | Key columns                                                                                                                                                                                                    | Notes                                                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `companies`            | `name`, `ats_provider`, `ats_identifier`, `category`, `last_scraped_at`, `website`, `source`, `funding_stage`                                                                                                  | Seeds come from `src/lib/scraper/companies.ts`; discovery adds more (`source` = `startupmap`, `yc`, `hn`, `hww`, `wsm` or `import`). `custom` = not scraped |
| `jobs`                 | `(company_id, external_id)` unique, `title`, `description`, `location`, `skills[]`, `employer`, `posted_at`, `content_hash`, `is_active`, `verified_at`                                                        | `employer` is set for job-board sources. The vector lives in `job_vectors` under the job `id`                                                               |
| `user_profiles`        | `id` (Clerk user id), `skills[]`, `location`, `is_fresher`, `experience_years`, `resume_text`, `resume_embedding_v2`, `current_role`, `vault_min_score`, `auto_vault`, `auto_overclock`, `overclock_daily_cap` | `location`: comma-separated cities, may contain `Remote`; `current_role`: comma-separated target roles                                                      |
| `job_vectors`          | `job_id` (deleted with its job), `embedding` (`halfvec(768)`)                                                                                                                                                  | Made by `gemini-embedding-001`. A job loses its vector when it closes                                                                                       |
| `user_dream_companies` | `(user_id, company_id)`                                                                                                                                                                                        |                                                                                                                                                             |
| `match_scores`         | `(user_id, job_id)` unique, `score`, `reasoning`, `section`, `status`, `auto_saved`, `stage`, `applied_at`, `notes`, `resume_version_id`                                                                       | The Vault and C2 · OPS. `status`: `new` / `saved` / `applied` / `dismissed`                                                                                 |
| `tailored_resumes`     | `(user_id, job_id)` unique, `content` (JSON), `base_score`, `projected_score`                                                                                                                                  | OVERCLOCK output; one per user and job                                                                                                                      |
| `gmail_links`          | `user_id`, `email`, `refresh_token_enc`, `last_synced_at`, `last_error`                                                                                                                                        | The refresh token is AES-256-GCM encrypted with `GMAIL_TOKEN_KEY`                                                                                           |
| `ops_events`           | `(user_id, external_id)` unique, `match_id`, `source`, `kind`, `summary`                                                                                                                                       | The application timeline (e.g. a rejection read from Gmail)                                                                                                 |
| `discovered_companies` | `(source, source_ref)` unique, `status`, `priority`, `company_id`, `note`                                                                                                                                      | Startups waiting for RADAR to find their ATS board                                                                                                          |
| `source_state`         | `source`, `synced_at`, `notes`                                                                                                                                                                                 | Per-directory crawl state: 48h sync time, resume cursor, pause                                                                                              |
| `scrape_logs`          | `company_id`, `status`, `jobs_found`, `error_message`                                                                                                                                                          | One row per company per run                                                                                                                                 |
| `pipeline_runs`        | counts per run, `notes` (failures)                                                                                                                                                                             | One row per `/api/cron` call; the dashboard's "jobs refreshed" reads it                                                                                     |

All server code uses the service-role client (`src/lib/supabase/client.ts`), so row-level security
policies only matter if the browser ever queries Supabase directly. Features whose migration has not been run
degrade gracefully (`isSchemaMissing` fallbacks) instead of breaking the page.

## Writing and testing a migration

- A schema change is a new numbered file in `supabase/migrations/`, add-only, ending with a `-- ROLLBACK` line and the
  commented SQL that undoes it.
- `bash scripts/test-migrations.sh` applies every file to a throwaway Postgres in Docker, runs each rollback block,
  applies the file again, and runs `supabase/tests/*.sql`. CI runs it on every push. It never connects to a real
  database.
- The code must keep working before a migration is applied: read new tables and functions through
  `isSchemaMissing` (`src/lib/supabase/errors.ts`) and fall back.
- `bash scripts/perf/up.sh` adds 120,000 jobs and 200,000 matches behind a local PostgREST, and
  `npx tsx scripts/perf/run.mts` times the reads the dashboard and the VERIFY cycle send.
