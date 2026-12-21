# RADAR upgrade log (batch 08)

One entry per phase. The plan is `docs/radar-upgrade-plan.md`. A commit cannot hold its own hash, so each entry's hash
and deploy result are written in by the commit after it.

## Phase 0 · baseline, audit and plan · 2026-12-21

- Goal: know the starting point, find every single-user assumption, write the plan.
- Planned and built: the same. `docs/radar-upgrade-plan.md` holds the plan, the baseline and the single-user map.
- Files: `docs/radar-upgrade-plan.md`, `docs/radar-upgrade-log.md`, `docs/extension-fix-log.md`.
- Baseline at `dec539b`: `npm run check` 603 tests pass, build compiles, Playwright 31 pass, CI green on the last 8
  commits in about 5 minutes.
- Findings (proof in the plan): every route uses the service-role client so RLS never applies; only migration 001 has
  policies; `answers.ts` carries the owner's repo, employers and cities; one AI key per provider for everyone;
  `/api/shani` is one token for one user; two routes let any user write the shared `jobs.resolved_url`.
- Skills and MCP: `find-skills` (`npx skills find` for PWA, RLS, launch, security and extension topics), `gh` for repo
  licence and last push, an Explore agent for the read-only audit.
- Decisions: flags come from the env list `RADAR_FLAGS` plus a per-user table, so a feature is off live until the
  owner turns it on. Migrations are tested on a Docker Postgres only. Small launch skills with one star were skipped.
- Batch 07: finished except its live check in a real signed-in Chrome, which the owner does from his own setup.
- Migrations: none. Env vars: none. Flags: none yet.
- Left or risky: Docker Desktop had to be started by hand on this machine; if it is down, migration tests cannot run.
- Commit: `850694d`. Deploy to Oracle: success.

## Phase 1 · small open fixes · 2026-12-21

- Goal: close six small open items before the larger work.
- Built:
  - Typo. Root cause: the places box saves free text, so a mistyped "Worldwie" was stored in `user_profiles.location`
    and shown as typed. `tidyPlaces` now writes any spelling of "worldwide" as "Worldwide" and keeps a repeated place
    once, on save (settings and onboarding routes) and on display. "Worldwide" is a suggestion in the places box.
  - Old links. `grep -rni "vercel.app"` over `src`, `scripts`, `supabase`, `extension`, `e2e` and `public` finds
    nothing. The only hits are the stats plates in `README.md` (`shailesh-stats.vercel.app`, a live image service),
    left as they are. Links saved in a profile live in the database (`user_profiles.portfolio` and
    `application_kit`); they are edited in Settings, and the server steps list has a read-only query to find them.
  - Pinecone. No code called it any more. Removed the two keys from `.env.example` and `ci.yml`, and corrected
    `docs/architecture.md` and the README's deploy section, which still described Vercel and Pinecone.
  - Deploy after CI. Root cause: `deploy.yml` and `ci.yml` both started on push, so a commit that failed its tests was
    still deployed. `deploy.yml` now calls `ci.yml` as its first job and the deploy job `needs` it. The server checks
    out the exact commit CI passed on, and skips a run whose commit is already behind the server's. Rollback is
    unchanged.
  - Logo. The app already drew the portfolio's dial (`RadarLogo.tsx`), but the favicon, the PWA and Apple icons and
    the extension's icons still showed the old "R" tile. The dial is now a file, `public/brand/radar-mark.svg`, with
    the full logo beside it (`radar-logo.svg`), and `node scripts/make-icons.mjs` draws every icon from it.
  - Scope filter. Three of the four rules already held and are tested. The fourth did not: a remote job open to one
    other country went to MAYBE. It is now hidden and counted under "Remote, one other country only". A posting that
    offers a visa or relocation still stays in the main feed.
- Files: `src/lib/geo/city-companies.ts`, `src/lib/discovery/filters.ts`, the settings and onboarding routes, the
  settings and dashboard pages, `.github/workflows/ci.yml` and `deploy.yml`, `.env.example`, `public/brand/`,
  `public/*.png`, `src/app/icon.svg`, `extension/icons/`, `scripts/make-icons.mjs`, docs.
- Skills and MCP: `humanizer` for the commit message. `sharp` (ships with Next.js) to draw the icons.
- Tests: `tidyPlaces` in `city-companies.test.ts`; remote for one country, remote anywhere, remote India and the visa
  case in `filters.test.ts`. `npm run check`: 603 pass. Build: compiles. Playwright: 31 pass.
- Decisions: one workflow with `needs:` over `workflow_run`, so one run shows CI and deploy and `gh run watch` covers
  both. The deploy group moved to the deploy job so every commit is still tested.
- The 2026-12-20 note put one-country remote jobs in MAYBE; the batch 08 brief says hidden, so the brief was followed.
  It is one line in `bucket()` if the owner wants MAYBE back.
- Migrations: none. Env vars: `PINECONE_API_KEY` and `PINECONE_INDEX_NAME` can be removed from the server. Flags: none.
- Extension: 1.56.1 (icons only).
- Commit: `24116d7`. CI and deploy ran as one run for the first time: success.

## Phase 2 · performance and closed jobs · 2026-12-21

- Goal: find why VERIFY runs into statement timeouts and why the dashboard is slow, fix the cause, and finish the
  closed-jobs path, with no cap on what the owner sees.
- How it was measured: a throwaway Postgres in Docker with every migration applied and 120,000 jobs, 200,000 matches
  and three accounts (`scripts/perf/seed.sql`), behind a local PostgREST so the app's own query helpers send the
  exact SQL they send live. Plans and buffer counts came from `auto_explain`. No live plan was read.
- Root causes, with proof:
  - `retireClosedMatches` read every new and saved match of every account (108,782 rows) and looked up each job:
    224,521 buffers to find 600 rows, and at most 1,000 per run. This is the "[VERIFY] closed-match cleanup skipped"
    timeout, and it grows with every account. Now one statement, `retire_closed_matches`: 5,645 buffers, no cap.
  - `reviveReopenedMatches` walked every retired match the same way: 65,612 buffers for the first 1,000. Now
    `revive_reopened_matches`, which reads the open jobs once and hashes them: 6,917 buffers.
  - The Vault and the applications were read in OFFSET pages ordered by id. Page n read and joined the pages before
    it again: 157,000 buffers for 4,652 Vault jobs. Now each page starts after the last id read, about 7,600 buffers
    a page with the new index.
  - Discovery pages were already fine (5,000 to 8,000 buffers for 500 rows, the index of migration 028).
- Built:
  - `supabase/migrations/035_closed_matches_in_one_statement.sql`: the two functions, the index
    `(user_id, status, id)` and an index for jobs with an end date. Rollback block included. Not applied anywhere.
  - `src/lib/pipeline/verify.ts` calls the functions and falls back to the old reads while 035 is not applied.
  - `src/lib/discovery/reads.ts`: the dashboard's reads moved out of the route so they can be tested and timed.
  - `closeExpired` in `src/lib/pipeline/scrape.ts`: an open job whose `expires_at` has passed is closed. No source
    filled that column before; JSearch does from phase 3.
  - `scripts/test-migrations.sh` (now a CI step), `supabase/tests/035_closed_matches.sql`, `scripts/perf/`.
  - `supabase/migrations/004_target_roles.sql`: `current_role` is a reserved word in Postgres, so the file failed on
    a fresh database. It is quoted now, which changes nothing where the column exists.
- Closed-jobs path, checked end to end: a feed that stops listing a job, a page that says closed, a month unseen and
  now a passed end date all set `is_active = false`. Its matches leave Discovery, the Vault and GHOST and come back
  if it reopens. Applied matches are never touched. The delete of migration 026 stays behind `RADAR_PRUNE_CLOSED`
  (unset = off) and the database test proves it keeps any job someone applied to or saved.
- No limit was added anywhere. The old cleanup's cap of 1,000 rows a run is gone.
- Files: the migration, `verify.ts`, `scrape.ts`, `reads.ts`, the dashboard route, `src/lib/supabase/fake.ts` (a
  recording stand-in for the Supabase client in tests), tests, `docs/database.md`, `ci.yml`.
- Skills and MCP: `supabase-postgres-best-practices`, `systematic-debugging`. Docker images `pgvector/pgvector:pg15`
  and `postgrest/postgrest:v12.2.3`, local only.
- Tests: `reads.test.ts` (4), `verify.test.ts` (+3), `scrape.test.ts` (+1), the SQL test (13 assertions).
  `npm run check`: 611 pass. Build: compiles. Playwright: 31 pass. Migration test: 35 applied, 035 rolled back and
  applied again.
- Decisions: functions over a trigger on `jobs.is_active`, because a sweep four times a day at 5,645 buffers is cheap
  and a trigger would add writes to every bulk close. The ceiling is noted in the migration.
- Migrations: 035, to be applied by the owner. Env vars: none. Flags: `RADAR_PRUNE_CLOSED` (already existed).
- Left: the live server's own plans were not read; the numbers above are from the local copy.
- Commit and deploy: written in by the next commit.
