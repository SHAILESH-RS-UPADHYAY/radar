# Recon as its own finder, JSearch, AI jobs, then Outreach: the plan

30 December 2026, written at commit `3a9e1a0` before any code. Part A comes first and works without Part B. Part B
starts only when Part A is live and the owner says go.

## What was asked

The owner's words, as a list that stays open until the last phase. A line is ticked only with its proof.

- [ ] A1. "JSearch is not running. Fix it."
- [ ] A2. "AI jobs are not coming. Find why and fix it. AI roles matter most to me."
- [ ] A3. "Recon is its own job finder, running 24/7 and pulling jobs for me. It must NOT take jobs from my job-alert
      emails (Indeed, LinkedIn and the rest). Discovery already shows those."
- [ ] A4. "Tell me which migrations are pending, explain each, run them safely."
- [ ] B1. "The Outreach panel is cluttered and hard to understand. Make it very clean", with a tag, tab or filter for
      each of five routes: a LinkedIn application and then a DM to a connection; a recruiter connection, then the
      careers page, an application and a request to be considered; the same with a founder; a founder or recruiter
      where no opening was found, by cold DM or mail; applications researched by hand, such as the UAE.
- [ ] B2. "A full trail per company: through whom, where and how I applied, which mail, cold mail or DM went, and
      replies." Mail replies come from the Gmail sync. A LinkedIn reply is marked by hand.
- [ ] B3. "Daily: at least 100 cold mail drafts that I review at night, and at least 50 new connections with founders,
      YC founders and recruiters, DMs ready the next day. Drafts visible in RADAR. Outreach reminds me."

## Rules that hold in every phase

1. The owner reviews and the owner sends. RADAR sends nothing. No code, extension or agent connects, messages or reads
   pages on LinkedIn.
2. RADAR sets no limit of its own on results. A provider's limit still holds.
3. Only free plans are used, and nothing that asks for a card.
4. AI work for an account runs on that account's own key. There is no shared or paid key behind it.
5. Recon shows jobs that ask for 0 to 2 years, in India or remote from anywhere. A job tied to a place outside India
   that offers no visa and no relocation is never shown there. Discovery's MAYBE stays as it is.
6. The Vercel project is never deleted. No secret, `.env` value or real contact is printed, logged or committed.
   `.env.production` changes only after the owner says yes.
7. No application is submitted and no message is sent in a test. `AGENTS.md` holds.
8. The live database is read over `ssh radar` with `psql`, SELECT only. A production migration runs only after the
   owner's yes for that one file.
9. Each phase is safe alone, also before its migration: a push deploys at once and the database does not roll back.

## Where things stand

| Check                            | 30 December 2026                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| `git pull`                       | already at `3a9e1a0`, tree clean, 624 commits                                               |
| Live site                        | `/api/health` gives `3a9e1a0`, database and vectors ok                                      |
| Last runs                        | pipeline 29 Dec 17:34 UTC, Recon 29 Dec 16:01 UTC, neither stale                            |
| Last deploy                      | "Deploy to Oracle" of `3a9e1a0`: success                                                    |
| `npm run check`                  | no type errors, lint 0 errors and 68 warnings, 1462 tests pass in 122 files                 |
| `node scripts/check-workers.mjs` | `radar-recon: ok`                                                                           |
| `npm run test:site`              | 203 of 204 pass. The one that failed is fixed: see the log entry of this plan               |
| Commit email                     | belongs to the owner's GitHub account: the last commit shows as theirs, verified            |
| Docker on the laptop             | not running; `scripts/test-migrations.sh` and the real-schema tests need it from phase 3 on |

## What the code says today

Read at `3a9e1a0`. Nothing on the live server was read for this table: phase 1 does that.

| #   | Finding                                                                                                      | Where                                                       |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| 1   | Both JSearch paths call `/search` with `page=1`                                                              | `scraper/jsearch.ts:144`, `scraper/boards.ts:775`           |
| 2   | A failed search becomes an empty list, so the read is logged `partial` with 0 jobs, never `failed`           | `jsearch.ts:216`, `pipeline/scrape.ts:583`                  |
| 3   | The fixed-city path walks `data.data` as a list and throws when it is an object                              | `boards.ts:794`                                             |
| 4   | Flag on and no account switched on in Settings: zero requests, and the read still counts as done             | `boards.ts:757`, `jsearch.ts:195`                           |
| 5   | "Remote" searches India. "Worldwide" sends no country, and the API then searches the US                      | `jsearch.ts:67`                                             |
| 6   | JSearch has no rank in the queue: it waits its turn among all boards, and a run reads about 300              | `scrape.ts:232`                                             |
| 7   | A second run on the same day starts from the day's first search again and spends units on repeats            | `jsearch.ts:193`, `jsearch.ts:213`                          |
| 8   | `ai_feeds` is read with `flagOn` alone: switched on for one account, it does nothing                         | `seed.ts:56`, `scrape.ts:730`, `api/dashboard/route.ts:285` |
| 9   | The AI list has 76 companies, 4 of them based in India                                                       | `data/ai-companies.json`                                    |
| 10  | A new job is scored by an estimate until it has a vector, and an estimate never enters the Vault             | `pipeline/match.ts:426`                                     |
| 11  | Vectors are made 200 s out of every 20 minutes, newest posting first                                         | `api/cron/embed/route.ts`, migration 030                    |
| 12  | The key that makes vectors is paced in memory, once per process                                              | `ai/embeddings.ts:91`, `embeddings.ts:271`                  |
| 13  | Recon fetches nothing. Each run reads 7 days of `match_scores` from every source, alert mails too            | `scout/scout.ts:303`                                        |
| 14  | The worker runs every 6 hours unless a setting says otherwise. `/api/cron` fetches and scores, every 3 hours | `scripts/recon.ts`, `env.ts`, `api/cron/route.ts`           |
| 15  | A read by company id skips the quota intervals and the wait after failures, and makes no vectors             | `scrape.ts:720`                                             |
| 16  | Scoring loads every open job and scores all of them for each account                                         | `match.ts:64`, `match.ts:420`                               |
| 17  | With the `plans` flag on, each Recon run takes one `scout` unit: 1 a day on free, 4 on overclock             | `scout.ts:417`, `plans.ts:17`                               |
| 18  | Every deploy deletes the worker and starts it again                                                          | `.github/workflows/deploy.yml`                              |
| 19  | Outreach is one table and one flat list with Kind and Status. No route, no draft text                        | migration 052, `outreach/entry.ts`                          |
| 20  | `outreach_log` already keeps `company_key`, so rows can be grouped by company without a new key              | `outreach/entry.ts:keysOf`                                  |
| 21  | The Gmail sync never touches `outreach_log`. Its search leaves out sent mail                                 | `integrations/gmail.ts:544`                                 |
| 22  | Drafts exist for interview replies only. A test asserts that no send address is ever called                  | `integrations/mail-drafts.ts`, its test line 83             |

Findings 7, 12, 17, 18 and 20 are new. The rest confirm the owner's own reading.

Not proven yet: that `/search` is retired for the owner's key. The API's documentation describes `/search-v2` (jobs
under `data.jobs`, a `cursor` for the next page, `num_pages` from 1 to 20, `country` defaulting to `us`) and still
lists `/search`. A request without a key is refused with 401 before the path is looked at, so it proves nothing.
Phase 1 reads the status the server logged for each failed search, which costs no request.

## Tools

| Tool                                                 | State                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| Context7                                             | connected; used for the JSearch docs (`/websites/openwebninja_api_jsearch`)  |
| superpowers                                          | installed, was switched off, is on now                                       |
| supabase-postgres-best-practices                     | installed; read before any SQL                                               |
| Playwright MCP, webapp-testing                       | connected and installed; pages are checked at 1366 and 360 px                |
| frontend-design                                      | installed; for `/recon` and Outreach                                         |
| `/code-review`, `/security-review`                   | built in                                                                     |
| security-guidance                                    | installed for this work (2.0.27, Apache-2.0)                                 |
| humanizer and the validator loop                     | installed; interface text and commit messages                                |
| systematic-debugging, verification-before-completion | installed                                                                    |
| `gh`                                                 | signed in on the laptop already; it only watches a deploy, with no new token |

- security-guidance reads each prompt, checks edits against patterns, and reviews the diff at each stop, commit and
  push. It keeps its state on the laptop, outside the repo.
- The code-review plugin was not added. It reviews pull requests, and this repo pushes to `main`.
- superpowers and security-guidance load at the next start of a session. Until then their skills are read from the
  files.
- skills.sh was searched for Gmail drafts, cold mail, deliverability, job boards and worker queues. The Gmail and job
  board skills have 1 to 81 installs or need a paid scraping account. Two on cold mail and deliverability are written
  for sales teams that send in bulk through sending tools. They are read in phase 7 before anything is decided. None
  was installed.
- `C:\Users\DELL\Favorites\github_skills\INDEX.md` was read. Its silent-failure reviewer and its TypeScript and
  security rules are read in the review phases. Nothing new was cloned.
- There is no database MCP and no GitHub MCP.
- Tools that need a sign-up or a key come up only in Part B: a free email finder, and keys for web push. Each is
  named to the owner first, with the exact step.

## Part A

Every phase ends the same way: tests written first and seen to fail, `npm run check`,
`node scripts/check-workers.mjs`, `npm run test:site`, `npm run test:extension` when `extension/` changed,
`bash scripts/test-migrations.sh` when SQL changed, an entry in `docs/radar-upgrade-log.md`, one commit, a push, and
the deploy watched until `/api/health` shows the commit. Interface text and the commit message go through the
validator loop and the humanizer. Scratch files are deleted before the commit.

### Phase 0. Plan

This file, the tools above and the baseline. The work waits here for the owner's go.

### Phase 1. What is true on the server, read only

Skill: systematic-debugging. This phase fixes nothing.

- `scripts/recon-diagnose.mts`: SELECTs only, run on the server with its own settings. It prints which flags are on,
  whether a JSearch key is set (never its value), the JSearch rows of `user_sources`, `usage_daily`, `companies` and
  `scrape_logs`, the saved searches as counts, the inbox by source with the alert mails apart, new matches in 24 hours
  by source with the AI ones apart, the jobs that wait for a vector, and the last eight pipeline runs. Account ids are
  cut to eight characters, and it prints no email, name or key.
- `src/test/read-only-scripts.test.ts`: fails when that script holds an insert, update, upsert, delete or an RPC that
  writes.
- By hand over `ssh radar`, with nvm loaded: `pm2 list`, the app's log lines for `JSearch`, `[RECON]`, `[EMBED-CRON]`
  and `[SEED]`, `crontab -l`, `/api/health`.
- Result: a table in the log with problem, proven cause, evidence and fix. Phases 2 to 4 follow that table. A cause
  that is not proven is not fixed.

Proof: each row of the table names the query or log line it rests on.

### Phase 2. JSearch

Skill: test-driven-development. Context7 for the API.

- `src/lib/scraper/jsearch.ts`: one request function for both paths. It calls `/search-v2` with `query`,
  `num_pages=1`, `date_posted`, `country`, `work_from_home` and a `cursor` when there is one, and no `page`. It reads
  `data.jobs`, and a bare list too, and returns the cursor for the next page. One page is one request of the 200, so
  a search reads one page unless the account asks for more.
- A failed request keeps its status. A 429 ends the run at once. When every request failed the read is recorded as
  `failed` with the status, so the admin sources page shows it and the wait after three failures applies.
- The last run is kept in `source_state` under `jsearch`: when, requests, jobs, failures, last status and error. It
  needs no migration. `GET /api/sources/jsearch` returns it and CONFIG://13 shows it in two more of the tiles that
  panel already has.
- `src/lib/scraper/boards.ts`: the fixed-city path goes if phase 1 shows it cannot run on the server (flag on,
  migration 036 applied). If it can run, it moves to the same request function.
- Daily: a quota source that is due is read with the AI companies, ahead of the queue (`readRank`). A run that was
  cut short carries on with the day's next search (finding 7).
- 200 requests a month: the caps stay at 6 a day. Of each day's searches, two in three come from the AI terms and one
  in three from the others, each list in rotation. Two searches that come out the same are sent once.
- Country: "Remote" and "Worldwide" both search the account's own country with the remote switch on. This assumes
  that a search in a country returns the remote jobs open to people there. The one real request checks it.
- Assumed, and a switch in the panel: accounts whose maximum experience is 2 years or less send
  `job_requirements=under_3_years_experience,no_experience`, so a request is not spent on ten senior roles.
- Tests first: the address and its parameters, both shapes, 404, 429, a timeout, an empty answer, an answer that is
  not JSON, two runs at once on one meter, a run that resumes, the AI share, the key in no error text, the Settings
  tiles at 1366 and 360 px. The response in the tests is built from the documented one until the owner allows one
  real request. That request is then recorded and replaces it.

Proof: the day after, `scrape_logs` holds a `success` read of JSearch with jobs, `usage_daily` shows at most 6
units, and Settings shows the run. A planted 404 in the tests is recorded as `failed` with its status.

Open: one shared key or a key per account. See "Decisions for the owner".

### Phase 3. AI jobs

Skills: test-driven-development, web research. Only causes that phase 1 proved are fixed.

- `ai_feeds`: the seed and the queue ask "has any account got it" (`anyoneHas`), the dashboard asks "has this account
  got it" (`flagFor`). Finding 8.
- The title filter: a list of real AI titles from the boards RADAR reads. Each one that is dropped today gets a test
  and the word that keeps it.
- `data/ai-companies.json`: `scripts/ai-companies.mjs` runs again with more candidates. As before, a board is kept
  when it is in RADAR's seed list or in the pinned public list of boards. A candidate found in neither is asked of
  the board's own public API, slowly, and kept only with the proof discovery already asks for: the answer names the
  company or its website. An address is never guessed.
- New sources: only a free public API or feed whose terms and robots.txt allow reading. The candidates are in the
  table below.
- The backlog of vectors, if phase 1 shows one: the fix is made where the vectors are made, with one pacer. Recon gets
  no second one.
- `scripts/recon-diagnose.mts` prints AI jobs per source in 24 hours. It is run before this phase ships and a day
  after.

Candidates from a first reading on 30 December. The counts are from one snapshot. Each source's terms and robots.txt
are opened again in this phase before any code is written for it.

| Candidate                                   | What it would add                                               | Condition                                                          |
| ------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------ |
| Public lists of ATS boards (MIT, CC BY 4.0) | 783 Keka and 423 Darwinbox boards, which RADAR has readers for  | boards only; RADAR reads each board itself, behind `more_sources`  |
| Stapply's daily dataset (CC0)               | the same boards with jobs: 546 AI titles in India on Keka alone | used to find boards; its copy of Y Combinator's pages is not taken |
| yc-oss lists by tag                         | 1,936 AI companies, 592 of them hiring                          | for the AI list and the discovery queue, like the file read today  |
| startup.jobs feeds by role                  | about 10 AI engineer jobs a day, 7 of 50 in India               | each job links to its page there, with a credit, kept 7 days       |
| RemoteYeah feeds                            | about 7 AI titles a day, remote                                 | read once a day: the feed keeps 3 days                             |
| Real Work From Anywhere feed                | about 10 AI titles in 18 days, all open from anywhere           | each job links to its page there                                   |

The two lists of boards are `kalil0321/ats-scrapers` (MIT) and `career-ops-hq/career-ops` (CC BY 4.0, so it gets a
credit line). Gem is an ATS RADAR has no reader for: 686 boards and 439 AI titles in that snapshot. A reader is
written only if Gem's own public API allows it.

Left out after the same reading: freehire (free for personal use only, and RADAR has other accounts); the boards of
Sequoia, Lightspeed and Peak XV (their platform's terms forbid automated reading); Y Combinator's own job pages (its
terms forbid scraping); Landing.jobs and Internshala (robots.txt closes their API); The Muse (its API answers 404);
Remote Rocketship (paid); Hacker News job posts (about 10 AI posts in 54 days, none in India).

Proof: the table of AI jobs per source, before and after.

### Phase 4. Recon, 24 hours a day

Skills: executing-plans, test-driven-development, supabase-postgres-best-practices, frontend-design, Playwright.

Alert mails:

- `src/lib/scout/scout.ts`: a match whose job came from a source in `ALERT_PROVIDERS` is never added to the inbox.
  The items already there are hidden from the list, the count and the digest. No row is deleted. A job the owner said
  Yes to stays: it is their own save. Discovery is not touched.

Scope:

- A job abroad, or a remote one open to one other country only, enters the inbox only when its posting offers a visa
  or relocation. Today that is a switch on each saved search, and it starts off. It becomes Recon's fixed rule, read
  against the country the account lives in.
- Years stay as they are: the lower of the search's maximum and the one in Preferences, which is 2 on the owner's
  account. A job that states no years is kept with its tag.

The fetch:

- `src/lib/pipeline/scrape.ts` is split in two without changing what `/api/cron` does: choosing the next boards
  (`dueForScrape`, `sittingOut`, `readRank`, the share of the public list) and reading them. Recon's loop uses both
  with its own pace, and leaves the housekeeping to `/api/cron`.
- A board is claimed before it is read: `last_scraped_at` is set only if it still holds the value that was read, so
  two readers cannot both win. It needs no migration. `/api/cron` claims the same way once Recon's fetch is on, and
  reads as today while it is off.
- Recon never reads an alert source. Quota sources keep their intervals, and a failed source keeps its wait.
- Recon makes no vectors. The embed route stays the only pacer of that key, so the free quota is used once.
- `src/lib/scout/fetch.ts` (new): one cycle is a small slice of boards, then scoring, then the saved searches, then a
  pause. AI companies come first in every slice.

Scoring only what is new:

- Migration 054 adds one function, `unscored_jobs`: the open jobs that have a vector and no match row for an account,
  with their similarity to its resume. Add-only, with its rollback and a SQL test.
- `src/lib/pipeline/match.ts`: the scoring of one job moves into one function that the full scan and Recon both
  call, so a job gets the same score either way. A test compares the two on the same jobs. The resume's shift is
  worked out once at the start and every 6 hours.
- The saved searches run for an account when scoring gave it something new, and every 6 hours as today.
- Before 054 the worker fetches, and the scoring stays with `/api/cron` as today.

Load and stopping:

- Two boards at a time, a pause between slices, and a board read in the last hours is not read again. Each is a
  setting with a default. Results are not capped.
- `ecosystem.config.js`: a memory limit for the worker, after which pm2 starts it again.
- A stop signal ends the loop between boards. Boards that were claimed and not read are given back. Every write can be
  repeated, so a kill in the middle loses nothing.
- The switch: a flag `recon_fetch`, set for an account from the admin page. No change to `.env.production`. Off, the
  worker does what it does today plus the alert rule.

What `/recon` shows:

- Last fetch, new in the inbox in 24 hours, and the same per source. It reads `scout_items` and the worker's
  heartbeat. Five small layouts go to the owner first as `design-options/recon-facts.html`, and only the pick is
  built, in both looks.
- `/api/health` reports the last fetch beside the last run.

Tests first: no provider in `ALERT_PROVIDERS` can enter the inbox or the fetch (one case per provider, read from the
list); Berlin with and without a visa line, "Remote (US)", "Remote, worldwide", Bengaluru, and a job asking 3 years;
two readers and one board, on the fake and on a real Postgres with PostgREST; a quota source claimed by one loop
is left by the other; a stop in the middle of a slice ends within 10 seconds and the next start finishes the work with
no item twice; a kill with no cleanup; a 429 from a board; the full scan and the new scoring agree; the page at 1366
and 360 px.

Proof: the tests, and phase 6.

### Phase 5. Migrations

Skill: supabase-postgres-best-practices.

- The log records 035 to 044 and 053 as applied, and 033 says so in its own header. The owner has said that 047,
  048, 049 and 052 are applied too. Nothing records 045, 046, 050 and 051. 029 is not applied on purpose. None of
  this is taken on trust: the live schema decides.
- `scripts/migration-status.sql`: SELECTs only. One line per migration from 028 on: does its column, table, function,
  index or constraint exist. It is run over `ssh radar` in a read-only transaction and gives the true list.
- For each pending file the owner gets, in Hinglish: what it does, what waits for it, the risk, the rollback.
- `bash scripts/test-migrations.sh` passes on the laptop, or CI shows it green.
- The backup command from the brief runs first, and the file's size is read.
- Then one file at a time, in order, each after its own yes, with the command from the brief. 028 and 030 build an
  index with `CONCURRENTLY`, which cannot run inside a transaction, so their statements go one by one. The status
  script runs again after each.
- New files from this plan (054, and a source name if phase 3 adds one) are applied the same way.

Proof: the status before and after each file, and the backup's size.

### Phase 6. Review and proof

- `/code-review` and `/security-review` on Part A. Every finding is reproduced before it is fixed.
- `/api/health` shows the last commit.
- 24 hours after Recon's fetch is on, `scripts/recon-diagnose.mts` and pm2 give: boards read, jobs found, new in the
  inbox, alert jobs in the inbox (must be 0), failed reads, the worker's memory, and its restarts that no deploy
  caused.
- Then a stop and a report in Hinglish: what was broken and the proof, what changed, commits, migrations, the numbers
  before and after, what is left for the owner.

## Part B. Outreach

Part B starts after Part A is live and the owner says go. Phase 7 settles the design, so what follows is an outline.

### Phase 7. Risk, then design

Skills: brainstorming, frontend-design.

- Read first, on the official pages: Gmail's sending limits, sender guidelines and program policy; LinkedIn's User
  Agreement, its invitation limits and its page on prohibited software.
- `docs/outreach-risk.md`, plainly: 100 mails a day is under Gmail's 500, yet unsolicited mail, spam reports and
  bounces can limit the account that also holds the interview mails; LinkedIn limits invitations and can restrict an
  account, and a DM can only follow an accepted invitation. It offers a slower start as the owner's choice. The
  targets stay 100 and 50 unless the owner changes them.
- The data model and the screens, as five whole layouts in `design-options/outreach-options.html`, with pictures.
  The owner picks one, and only that one is built.

### Phase 8. Routes, the company trail, three screens

Skills: supabase-postgres-best-practices, test-driven-development, frontend-design, Playwright.

- An add-only migration: a `route` on each row (the five, and `unsorted`), the full draft text, and a do-not-contact
  list where a "no" is for good.
- Old rows get a route where it is certain from their kind, and `unsorted` otherwise.
- A company view built on `company_key`: people, applications, messages, replies and the next step.
- TODAY, COMPANIES and LOG. One main action on a card, plain words, the detail on a tap.
- A "they replied" button for LinkedIn.
- The agent-key API keeps answering as it does. New fields are optional.
- Each account sees its own rows only. The cross-account test grows with every new read.

### Phase 9. Gmail

- A draft lives in RADAR. APPROVE creates a Gmail draft and keeps its draft and thread ids. No send address is ever
  called, and the test that says so covers the new code.
- With read access a row turns sent when the owner sends it, replied when an answer comes, and bounced on a delivery
  failure. A rising share of bounces is shown as a warning.
- Past outreach is read from Sent into the company trails, as a dry run first.
- What Google asks of an app that offers `gmail.compose` to other people is read on Google's pages and told to the
  owner.

### Phase 10. The daily queue

- People come from sources whose terms and robots.txt allow it, and from the owner's own CSV or pasted profile
  links. Nothing is read from LinkedIn.
- An address is used only when it is published or properly verified, and its domain takes mail. A guess is never
  called ready. If a day gives 63, the screen says "63 of 100" and why.
- Before a draft: the outreach log and the Gmail history are checked. Nobody is written to twice.
- 50 connections a day as a list with the profile link, an optional short note, the DM, a copy button and an
  open-profile button. The owner sends by hand.
- Writing: facts from the owner's profile only, the projects that fit, plain mails, lowercase DMs, Mohali as the
  place, no years of experience. Every draft goes through the humanize step. One that fails is flagged and not queued.
- Attachment: the tailored resume already sent to that recipient, else the latest correct one.
- The AI calls run on the owner's own key, in batches overnight, with what is left of the quota on screen.
- A night review screen that is fast on a phone. A badge in the app, and web push only if the owner says yes.

### Phase 11. Review and one real day

`/code-review`, `/security-review`, then one day with the owner sending: drafts ready, sent ones marked, a reply
found, the trail right, no duplicate, nothing sent by RADAR.

## Risks

| Risk                                                   | How it is held                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Splitting `scrape.ts` changes what Discovery gets      | Tests of today's behaviour first. `/api/cron` reads as today while the switch is off       |
| More reads bring a 429 or a block from a board         | A pause between slices, the existing wait after failures, quota sources on their intervals |
| More writes load the database the server shares        | Two boards at a time. Phase 6 measures it, and the pace is a setting                       |
| Two processes spend the vector quota twice             | Recon makes no vectors                                                                     |
| A broken JSearch burns the 200 requests                | No retry, a 429 ends the run, the meter counts every try                                   |
| A deploy restarts the worker in the middle of its work | Its state is in the database, every write can be repeated, claims are given back           |
| The alert rule hides something the owner wanted        | Nothing is deleted. The rule is one function                                               |
| A secret or a contact reaches a log or the repo        | Scripts print "set" or "not set". Test data is public postings and invented people         |
| A migration harms live data                            | A backup first, add-only files, one at a time, each checked                                |
| Mail or LinkedIn volume costs the owner an account     | `docs/outreach-risk.md` before any design. RADAR sends nothing                             |

## Decisions for the owner

1. JSearch: one shared key, or a key per account.
   - Shared: nobody has to do anything. All accounts split 200 requests a month, 6 a day together, and one block stops
     everyone.
   - Per account: each account adds its own free key and gets its own 200. The jobs go to the pool all accounts read,
     so every key widens it. It matches the rule for AI keys. It needs a sign-up from each person and about half a
     day of work here.
   - Suggested: per account, with the server's key kept as the owner's, so nothing changes for the owner.
2. A job from an alert mail that the owner put off with LATER in Recon. Until now LATER always stays. Suggested: it is
   hidden with the other alert jobs, since Discovery shows it.
3. The plan limits on Recon runs (finding 17) stay as they are. The owner's account has none. Say so if other accounts
   should get more.
4. One real JSearch request, after phase 2 is live, to record a true answer.
5. Recon's visa rule becomes fixed for every account, where it is a switch on each saved search today. Say so if other
   accounts should keep the switch.

## Left out, and why

- A second copy of the scraper for Recon: one reader with two callers is less to keep right.
- A lock table or a lease column: the claim on `last_scraped_at` gives the same safety with no migration.
- Vectors made by the worker: two pacers on one free quota would spend it twice.
