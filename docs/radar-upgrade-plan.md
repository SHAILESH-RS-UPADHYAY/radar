# RADAR upgrade plan (batch 08)

Written 2026-12-21, before any code. The goal is to take RADAR from one person's tool to a product several people can
use, and to close what is still open. The log of what was built is `docs/radar-upgrade-log.md`.

## What was asked

1. Small open fixes: typo, old links, Pinecone leftovers, deploy after CI, logo, scope filter check.
2. Performance and closed jobs, with no cap on results.
3. JSearch as a full source with a daily budget.
4. AI company feeds, tagged and boosted.
5. More sources: India ATS adapters, a large company seed list, alert mail parsers, a source health page.
6. Multi-user foundation: user scoping, RLS, plans, usage meter, flags, rate limits, zod, onboarding.
7. Bring your own AI key, and AI routing.
8. Overclock as the pro plan, with an admin page. No payments.
9. NEEDS YOU memory: an answer bank per user.
10. Recon (internal name: scout): saved searches, a worker, an inbox with Yes / No / Later, tailoring with a fact check.
11. Gmail reply drafts and Calendar events, behind a flag.
12. Phone: PWA, share target, Assist view, the extension on Edge and Firefox.
13. Hardening and release.

Phase 0 is this plan and the baseline.

## Rules that hold in every phase

- Only `main`. One signed commit per phase with code, tests and the log entry. Push, then watch the Oracle deploy.
- Every push deploys live. So every new feature sits behind a flag that is off by default, and every read of a new
  table treats "table does not exist" as "feature not there": hidden in the UI, no 500.
- Schema changes are numbered migration files (next is 035) with a rollback block at the bottom. They are run only on a
  throwaway Postgres in Docker (`pgvector/pgvector`). Nothing here applies a migration to the live database.
- No secret is printed, logged or committed. New env vars go into `.env.example` and the server steps list.
- Root cause first, written in the commit body.
- Testing is done in Playwright's own Chromium and on saved pages and fixtures. No running Chrome is attached to, and
  no live job site is opened (owner, 2026-12-21).
- RADAR never fills the owner's own boxes (declarations, 18+, work authorisation, consent, privacy) and never sends an
  application by itself outside the existing HACK fuse rules. No LinkedIn or Indeed scraping. robots.txt and rate
  limits are respected.
- After each phase: `npm run check`, `npm run build`, `npm run test:extension`.

## Baseline (commit `dec539b`)

- `npm run check`: 603 tests in 63 files pass. Lint: 0 errors, 2 old warnings in `extension/fill.js`.
- `npm run build`: compiles, 27 static pages.
- Playwright extension tests: 31 pass.
- CI takes about 5 minutes and has passed on the last 8 commits. Deploy runs on push without waiting for it.

## Where the code assumes one user

Found by a read-only audit of routes, migrations, cron code, AI calls and the extension.

- Every API route uses the Supabase service-role client, so RLS never applies. Each user-table query checked is
  filtered by the signed-in user, but the database would not catch a missed filter. Only migration 001 has policies.
- `src/lib/apply/answers.ts`: the answer to "a link to something you built" is the owner's repo and employer, the
  system prompt names the owner's employers and projects, and one rule rewrites answers about AgentHub.
- The owner's cities are defaults: `src/lib/scraper/boards.ts` (Mohali, Chandigarh), `extension/fill.js` (the place
  fallback list), and the Tricity rule in `answers.ts`.
- `extension/preflight.js` has the owner's phone number in a comment.
- One key per AI provider for everyone, with no per-user count or limit.
- `/api/shani` maps one env token to one user id.
- `legacy-claim.ts` moves all rows of an old Clerk id to whoever verifies the legacy email.
- Alert mail jobs with no owner go to the oldest Gmail link. Ownership is kept in `source_state` under a text key.
- Any user can overwrite the shared `jobs.resolved_url` (`apply/landed`, `apply/resolve`) and add rows to the shared
  `discovered_companies` (`discovery` POST).
- The extension keeps one resume PDF per browser.
- Most routes read their body by hand, without zod. `/api/health` has no auth (it returns counts only).

Tables with a user key: `user_profiles` (id), `user_dream_companies`, `match_scores`, `tailored_resumes`,
`gmail_links`, `ops_events`, `apply_queue`, `coach_notes`. Shared and fine: `companies`, `jobs`, `job_vectors`,
`pipeline_runs`, `scrape_logs`, `discovered_companies`.

## Shared building blocks

These come first inside the phase that needs them and are reused after.

- Flags: `src/lib/flags.ts`. A flag is on when the env list `RADAR_FLAGS` names it, or when a row in `user_flags`
  turns it on for that user. A missing table means env only. Phase 3 adds the file; phase 6 adds the table.
- Missing tables: one helper that recognises Postgres `42P01` and PostgREST `PGRST205`.
- Migration test: `scripts/test-migrations.sh` starts a Postgres container, creates the Supabase roles, applies 001 to
  the newest file, runs each new rollback block, and applies again.
- Plans and limits: `src/lib/plans.ts` (config) and `canUse(user, action)` (phase 6).

## Phases

| #   | Ships                                                             | Touches                                                                 | Flag                               | Checked by                                            |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| 0   | This plan, baseline, single-user map                              | `docs/`                                                                 | none                               | baseline runs                                         |
| 1   | Typo, links, Pinecone removal, deploy after CI, logo, scope check | settings UI, `.env.example`, workflows, `public/`, discovery filters    | none                               | unit tests, workflow lint by reading                  |
| 2   | Query fixes, indexes, closed-jobs prune finished                  | dashboard and vault routes, `src/lib/pipeline/verify.ts`, migration 035 | `RADAR_PRUNE_CLOSED` (env, exists) | query helper tests, EXPLAIN on Docker Postgres        |
| 3   | JSearch adapter with budget and settings                          | `src/lib/scraper/`, settings route and UI, migration 036                | `jsearch`                          | mocked API tests                                      |
| 4   | AI company list, feeds, tag, boost, chip                          | `data/ai-companies.json`, scraper, matcher, dashboard                   | `ai_feeds`                         | fixture tests                                         |
| 5   | India ATS adapters, seed list, alert parsers, health page         | `src/lib/scraper/`, `src/lib/integrations/`, admin page                 | `more_sources`                     | fixture tests                                         |
| 6   | RLS, plans, usage meter, flags table, rate limit, zod             | every route, `src/lib/`, migration 037                                  | `plans`                            | cross-user test, RLS test on Docker Postgres          |
| 7   | Own AI keys, AI router, usage per call                            | `src/lib/ai/`, settings, migration 038                                  | `byok`                             | crypto, redaction and router tests                    |
| 8   | Overclock plan, plan card, admin page, extension shows plan       | settings, `/admin`, extension panel                                     | `plans`                            | unit and extension tests                              |
| 9   | Answer bank, My answers, reuse on fill                            | `src/lib/apply/`, settings, extension, migration 039                    | `answer_bank`                      | matching and privacy tests                            |
| 10  | Recon (scout): searches, worker, inbox, tailor with fact check    | `scripts/scout.ts`, `src/lib/scout/`, dashboard, migration 040          | `scout`                            | fake-clock worker tests, scoring and fact check tests |
| 11  | Gmail drafts, Calendar events                                     | `src/lib/integrations/`, settings                                       | `gmail_drafts`                     | mocked Google API tests                               |
| 12  | PWA, share target, Assist view, Edge and Firefox builds           | `public/`, `src/app/`, `extension/`, build script                       | `assist`, `share`                  | Playwright phone emulation, `web-ext lint`            |
| 13  | Headers, CSRF, audit log, health, draft legal pages, release      | `next.config.ts`, `src/proxy.ts`, migration 041                         | none                               | security review, full run                             |

Order follows the brief. Phase 6 comes before 7 to 10 because they all need plans, flags and the usage meter.

## Tools

Already installed and used: `humanizer`, `find-skills`, `systematic-debugging`, `verification-before-completion`,
`supabase-postgres-best-practices`, `security-auditor`, `code-reviewer`, `webapp-testing`,
`content-script-developer`, `playwright-chrome-extension-testing`, Context7, Playwright, Chrome DevTools MCP (its own
isolated browser only).

Looked up with `npx skills find` and on GitHub on 2026-12-21:

| Candidate                                  | Found                       | Decision                                                         |
| ------------------------------------------ | --------------------------- | ---------------------------------------------------------------- |
| `whawkinsiv/claude-code-skills` (go-live)  | MIT, 279 stars, Oct 2026    | read as a checklist in phase 13                                  |
| `samber/cc-skills` (site-launch-checklist) | MIT, 388 stars, Dec 2026    | read as a checklist in phase 13                                  |
| `popey/claude-code-skills`                 | MIT, 1 star                 | skip: too small to trust over the two above                      |
| `harmansidhudev/shipwise`                  | MIT, 1 star                 | skip: same reason                                                |
| `buildgreatproducts/launch-checklist`      | not found                   | skip                                                             |
| `owasp/secure-agent-playbook`              | no clear licence, 273 stars | read `web-security-review` in phase 13, not installed            |
| `trailofbits/skills`                       | CC-BY-SA-4.0, 9k stars      | read the relevant skill in phase 13, not installed               |
| `supabase/agent-skills`                    | MIT, 3k stars               | already installed as `supabase-postgres-best-practices`          |
| `supabase-rls-kit.surge.sh` skills         | source is a surge.sh page   | skip: not a repo that can be read                                |
| `obra/superpowers`                         | MIT                         | its debugging and verification skills are already installed      |
| Next.js PWA skills (`nextjs-pwa`)          | small repos                 | decide in phase 12 after reading Serwist's docs through Context7 |
| `Riley-Dorrington/job-board-aggregator`    | MIT, 196 stars, Dec 2026    | data source for the phase 5 seed list, licence kept with the row |

Nothing above needs a key, a sign-up, sudo or money. JSearch needs `JSEARCH_API_KEY` on the server; tests mock it.

## Risks

- Deploy on every push: a half-built feature could show up live. Flags off by default and the missing-table helper are
  the guard, and each phase checks the flag-off path in a test.
- Deploy after CI (phase 1) makes every later deploy wait about 5 minutes and stop when CI is red. That is the point,
  and the rollback stays.
- RLS is written and tested on Docker Postgres but the app keeps the service role, so the user filters in code stay
  the first guard. A test fails when a query on a user table has no user filter.
- Migrations are not applied here. Until the owner applies them, everything in phases 3 to 12 stays hidden.
- The size of the batch: each phase ships the smallest version that works and is tested, and the log says plainly
  what was left out.
- Serwist on Next 16 with Turbopack is unproven here. If it does not build, the existing service worker stays and the
  log says so.
- Dossier is AGPL. Recon (called Scout until batch 09) is written from the feature list in the brief, without reading
  Dossier's code.
