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
- Commit and deploy: written in by the next commit.
