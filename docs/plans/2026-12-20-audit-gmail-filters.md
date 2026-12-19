# RADAR: audit, Gmail reconnect, Discovery filters + Maybe tab

## Phase 0: tools and plan

- Check what's already set up: Context7, Playwright MCP and the webapp-testing skill are loaded. The Supabase MCP isn't authenticated yet, so I'll ask you for a read-only token or fall back to a read-only tsx script.
- Context7: Clerk `auth()` in Route Handlers on Next.js 16, supabase-js select/update, Vitest.
- Copy this plan into docs/plans/2026-12-20-audit-gmail-filters.md, then commit and push.

## Phase 1: audit 831950f..7ee2c23 (39 commits)

- Run vitest, lint, tsc, next build and e2e/extension-power.spec.ts. Record the baseline.
- Run /code-review on the range, with extra focus on /api/shani (28ed5e2): token check in `tokenUser`, `isUuid` and the int clamps, the status whitelist, no service key or other users' rows exposed, and the POST path.
- Fix confirmed bugs only, one test each, then commit and push.

## Phase 2: Gmail reconnect

- connect: state = base64url(userId.exp.nonce) + HMAC-SHA256 keyed on GMAIL_TOKEN_KEY (already a server secret), 10 min expiry. Keep the cookie.
- callback: keep the cookie == state check, verify the HMAC and expiry, and use auth().userId ?? the userId from the state. If both are missing, go to `signed-out`. Never redirect to /sign-in.
- Settings: add a message for `gmail=signed-out`.
- Tests: valid, tampered, expired, denied, no-refresh-token. Commit and push.

## Phase 3: Discovery 1000 → 336

- A: a read-only script runs the dashboard filters on your matches and prints a count per filter (ancient, abroadOnsite, notAJobPage, sales, internship, belowPayFloor, tooSenior, askTooMuch, applied-company, hideCountryLimited dismissals). To do this I'll pull the filter predicates out of route.ts into src/lib/discovery/filters.ts so the script and the route run the same code.
- B: fix filters that hide the wrong jobs (regex or country bugs), each with a test. The product rules stay the same.
- C: `posting_max_age_days` user setting (7/14/30/60/120, default 14). Needs a migration column. I'll ask before applying it, or store it in the existing settings JSON if that's where it fits.
- D: src/lib/geo/sponsorship.ts checks for negatives first, then positives. A bucket() function returns main+badge / maybe+reason / hidden. abroadOnsite and hideCountryLimited send jobs abroad to Maybe instead of hiding them. Maybe jobs are left out of the main count and Ghost Mode. India and Anywhere/Global/APAC jobs stay as they are.
- D4: restore matches dismissed by hideCountryLimited (their note marks them) through setMatchStatus. Matches you dismissed yourself don't carry that note, so they stay dismissed.
- D tests: positive and negative wording for the detector, the bucket table, and a Playwright check for the Maybe tab and badge.
- E: a collapsible "Hidden by filters" block driven by the same counts the API returns. Commit and push.

## Phase 4: review and ship

- Run /code-review and /security-review on the whole task and fix what they find.
- Get all gates green, push, watch "Deploy to Oracle", then curl https://radar-jobs.tech/.
- Report: changes per phase, filter table before and after (main and Maybe), Gmail status, and the Clerk production steps (new prod instance, DNS CNAMEs, Google OAuth client for Clerk, swap pk_live/sk_live in the Oracle env and GitHub secrets, redeploy).

## Things I may need from you

- A Supabase read-only access token (only if you want the MCP instead of a script).
- An OK before applying the migration for the age-window column.

## Owner decisions (2026-12-20)

- No Supabase MCP: Phase 3A uses a SELECT-only script; queries are shown before running.
- Age-window migration approved if add-only: new column, default 14, rollback step in the report.
