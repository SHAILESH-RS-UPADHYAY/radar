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
- Commit and deploy: written in by the next commit.
