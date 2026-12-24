# Batch 17 plan: more job sources for Europe and the Gulf

Written on 24 December 2026, before any code. The brief came while batch 15 was at phase 2f. It asks to run right
after that phase, so it sits between phases 2f and 2c of batch 15.

## What was asked

1. RADAR finds by itself the jobs that were found by hand this week: AI, LLM and ML, applied AI, forward deployed,
   full stack, backend, data and junior software roles in Europe, the UAE and the Gulf, or remote and open to India.
2. Check first, skip what already works, build only what is missing. A table comes first: source, status, proof,
   what will be done. The owner sees it before the work goes on.
3. Finding and filtering are plain code: public APIs, regex and the embeddings RADAR already has. No paid model call
   is needed for a job to show up.
4. The method of six hand scripts moves into RADAR's own TypeScript: read many Ashby, Greenhouse and Lever boards and
   stop at the first 429; try company names from public feeds as board addresses; Jobs by Workable by role and
   country; SmartRecruiters' search by role and country; the title, place, language, sponsorship and years rules; a
   check against every company already applied to.
5. It runs on the crons the server has, in small slices, with a saved position per source. Fast sources at least once
   a day, the big imported list in rotation, slow searches a few countries per run.
6. A source that fails 3 times in a row waits longer and shows on the admin sources page. The rest go on.
7. If no new job has come for 12 hours, or a cron has not run, RADAR says so.
8. Jobs that are gone from their board are closed.
9. Proof: 24 hours left alone, then jobs found per run and per source, and the failures.
10. Seven steps in order: add the owner's private list of boards; read them on time; Jobs by Workable for 27 more
    countries; SmartRecruiters' public search; Personio `.com` and Teamtailor's regional hosts; company names from
    public feeds; ATS and boards with no adapter yet.
11. What a good job is, for ranking and never for deleting: up to 2 years asked or none stated; sponsorship offered or
    not mentioned; no language the owner does not speak; INR 80,000 a month or more, or not stated. The reason a job
    was pushed down is shown, so the owner can overrule it.
12. A company already applied to is never shown as new. The match is on company name, job title and link together,
    and one employer can go by two names.
13. A test for every new or changed adapter with a trimmed real response. Public endpoints only, few requests, a pause
    between them. No login, no CAPTCHA, no way round a block.
14. A before and after table: active boards, jobs read per run, new fitting jobs by region, run time, failures.
15. 30 of the new matches are looked at by hand. Under 20 true fits, the filter is fixed and looked at again.
16. The pipeline's time limit and the database's size stay within what the server allows.
17. For the plan: research on the web first, the find-skills search, every skill and MCP server the work needs set up
    before phase 1, then phase by phase with one clean commit each.

The owner's list of boards is private. It never enters the repo, and nothing here says where a company on it came
from. A company from it is one more line in `companies.ts` like any other.

## What is there today

Read from the code on 24 December. The live server's flags, crontab and row counts were not read.

| Source or rule                                   | Status  | Proof                                              | What this batch does                               |
| ------------------------------------------------ | ------- | -------------------------------------------------- | -------------------------------------------------- |
| Greenhouse, Lever US and EU, Ashby, Workable     | works   | `scraper/adapters.ts:50-233`                       | nothing                                            |
| Greenhouse boards hosted in the EU               | works   | same API host; no EU host exists in DNS            | add the companies                                  |
| Recruitee, Breezy, Personio, Teamtailor adapters | works   | `adapters.ts:284-489`; no company uses them yet    | add companies                                      |
| Personio `.com`                                  | partly  | `discovery/ats.ts:65`, `adapters.ts:306`           | same feed on both hosts; accept both, test it      |
| Teamtailor `x.na.teamtailor.com`                 | partly  | `ats.ts:67` takes three-part hosts only            | accept regional hosts                              |
| Companies in the seed list                       | 284     | `scraper/companies.ts`                             | add the missing boards after a slow check          |
| Public board list (15,862 boards)                | works   | `scraper/board-import.ts:9-23`, 25% of reads       | keep; it stays behind the picked companies         |
| Which board is read next                         | partly  | `pipeline/scrape.ts:627-653`: oldest read first    | Europe and Gulf seeds once a day at least          |
| A board that keeps failing                       | missing | `scrape.ts:528`; only 404s retire a board          | wait longer after 3 failures, show it              |
| Jobs by Workable                                 | partly  | `scraper/boards.ts:165-261`: India and UAE only    | 27 more countries in rotation, a saved position    |
| A 429 from Jobs by Workable                      | partly  | `scraper/utils.ts:41-60`: two quick retries        | stop, keep what was read, wait                     |
| SmartRecruiters search across companies          | missing | `adapters.ts:239-281` reads one company            | a board that finds companies by role and country   |
| Names tried as board addresses                   | partly  | `discovery/run.ts:480-507`: four ATS, not paced    | add Lever EU, Recruitee, Personio; pace the probes |
| Names from Arbeitnow                             | missing | `run.ts:169-174`                                   | add the feed's employers to discovery              |
| JOIN, Pinpoint, Homerun, Manatal                 | missing | not in `Provider`, `types/index.ts:5-22`           | four adapters                                      |
| Landing.jobs, Berlin Startup Jobs, The Hub       | missing | not in `boards.ts`                                 | three boards                                       |
| Closing jobs gone from a board                   | works   | `scrape.ts:73-114`, `pipeline/verify.ts:39-53`     | nothing                                            |
| Years of experience, numbers and words           | works   | `experience.ts:14-19, 128-191`                     | add the "highest is 4 or less" half of the rule    |
| Senior, lead, staff, manager pushed down         | works   | `ai/matcher.ts:132-199`                            | nothing                                            |
| "No sponsorship"                                 | partly  | `geo/sponsorship.ts:11`, `discovery/filters.ts:58` | push down, with its own reason                     |
| A required language                              | partly  | `pipeline/match.ts:408-410`: not the description   | read the description too                           |
| Pay floor                                        | partly  | `vault/filters.ts:245`: 8.4 LPA                    | INR 80,000 a month, as asked                       |
| Why a job was pushed down, per job               | missing | `dashboard/page.tsx:1326-1337` shows counts        | the reason on the job, and an overrule             |
| Never apply twice                                | works   | `apply/start.ts:37-39`, `apply/applied.ts:128-145` | nothing                                            |
| One employer under two names                     | missing | `applied.ts:67-97` handles spellings only          | a private alias list per user                      |
| A job with no vector                             | partly  | `match.ts:394-399`: shown only by a title twin     | score by keywords when there is no vector          |
| A paid model call to show a job                  | none    | scoring is a formula; vectors are free tier        | nothing                                            |
| Health per provider                              | works   | migration 037, `admin/sources/page.tsx:62-93`      | add per source: position, failures, next read      |
| A message when the pipeline is quiet             | partly  | dashboard banner at 48 h; no outgoing channel      | 12 h, and a morning count per source               |

## Research

Each endpoint below answered one request without a sign-in on 24 December, unless it says otherwise.

| Source                | Endpoint                                                     | Has                      | Terms and robots                   | Verdict            |
| --------------------- | ------------------------------------------------------------ | ------------------------ | ---------------------------------- | ------------------ |
| JOIN                  | `join.com/companies/{slug}`, jobs in the page                | title, place             | robots allows `/companies/`        | add                |
| Pinpoint              | `{sub}.pinpointhq.com/postings.json`                         | text, place              | none found                         | add                |
| Homerun               | `feed.homerun.co/{sub}` (Atom)                               | text, place as free text | allowed                            | add                |
| Manatal               | `api.manatal.com/open/v3/career-page/{slug}/jobs/`           | text, place, no date     | no robots file                     | add                |
| Zoho Recruit          | `{host}/recruit/v2/public/Job_Openings?...`                  | short text               | undocumented                       | later              |
| Oracle Recruiting     | `{host}/hcmRestApi/.../recruitingCEJobRequisitions`          | title, place             | documented REST                    | later              |
| Comeet                | needs a token from each careers page                         | text                     | documented                         | skip: small        |
| Factorial             | HTML only                                                    | list                     | unclear                            | skip               |
| Betterteam            | none found                                                   |                          |                                    | skip               |
| Jobvite               | XML only where a customer has switched it on                 |                          | undocumented                       | skip               |
| iCIMS                 | HTML; the XML feed is for partners                           |                          |                                    | skip               |
| SAP SuccessFactors    | differs per tenant; the test request got a 404               |                          |                                    | skip               |
| Personio              | `{sub}.jobs.personio.de/xml` and the same on `.com`          | text, office             | documented, off for some customers | both hosts         |
| Teamtailor            | `{host}/jobs.json`, also `{sub}.na.teamtailor.com`           | text, places             | allowed                            | regional hosts     |
| SmartRecruiters       | `jobs.smartrecruiters.com/sr-jobs/search?keyword=`           | title, company, country  | undocumented, no robots file       | add, see risk 2    |
| Jobs by Workable      | `jobs.workable.com/api/v1/jobs?query=&location=&pageToken=`  | text, place              | robots allows it                   | rotate             |
| Workable's XML feed   | `www.workable.com/boards/workable.xml`, once an hour at most | every customer's jobs    | documented for job boards          | measure in phase 3 |
| Landing.jobs          | `landing.jobs/feed` (Atom)                                   | text, country, pay       | feed allowed, `/api/` is not       | add the feed       |
| Berlin Startup Jobs   | `berlinstartupjobs.com/feed/`                                | text                     | allowed                            | add                |
| The Hub               | `thehub.io/api/v2/jobsandfeatured?page=`                     | title, company, place    | robots allows it                   | add                |
| Bayt                  | none                                                         |                          | robots forbids the search pages    | skip               |
| NaukriGulf            | none                                                         |                          | terms forbid crawlers              | skip               |
| GulfTalent            | none                                                         |                          | unclear                            | skip; alert mails  |
| EURES                 | no open API                                                  |                          |                                    | skip               |
| Relocate.me           | none                                                         |                          | robots forbids `/api/`             | skip               |
| Welcome to the Jungle | a locked search key                                          |                          | terms forbid robots                | skip               |

Arbeitnow, Remotive, Remote OK, Himalayas, Jobicy and Working Nomads are read already.

Open lists of board addresses, all MIT: `kalil0321/ats-scrapers` (one CSV per ATS, about 90 of them, JOIN, Personio,
Teamtailor, Pinpoint, Homerun and Manatal among them), `Riley-Dorrington/job-board-aggregator` (the list RADAR imports
today) and `career-ops-hq/career-ops` (the endpoints written up in `docs/SUPPORTED_JOB_BOARDS.md`).

Sources: https://developers.greenhouse.io/job-board.html, https://developer.personio.de/reference/get_xml,
https://developers.smartrecruiters.com/docs/posting-api, https://api.smartrecruiters.com/robots.txt,
https://help.workable.com/hc/en-us/articles/4420464031767, https://jobs.workable.com/robots.txt,
https://join.com/robots.txt, https://developers.homerun.co/,
https://docs.oracle.com/en/cloud/saas/human-resources/farws/op-recruitingcejobrequisitions-get.html,
https://www.bayt.com/robots.txt, https://naukrigulf.com/terms-and-conditions, https://landing.jobs/robots.txt,
https://relocate.me/robots.txt, https://thehub.io/robots.txt, https://berlinstartupjobs.com/robots.txt,
https://solutions.welcometothejungle.com/en/terms-of-use, https://github.com/kalil0321/ats-scrapers,
https://github.com/career-ops-hq/career-ops, https://github.com/applypack/applypack.

## Tools

Used, all installed already: `systematic-debugging`, `verification-before-completion`,
`supabase-postgres-best-practices` and the hub's `postgres-patterns` and `database-migrations` for the one migration,
the hub's `api-connector-builder` for the adapters' shape, `ecc-search-first`, Context7 for any library call that is
new to the repo, Playwright for the admin page and the dashboard, `humanizer` for commit messages and copy,
`/code-review` and `/security-review` at the end.

Left out: the job scraping skills on skills.sh (27 to 593 installs, unknown authors, and one needs a paid Apify
account); `speedyapply/JobSpy` (it reads LinkedIn and Indeed, which RADAR's rules forbid); the job MCP servers
(`openings-mcp` and others), since RADAR's own crons must do this work with no session open. Nothing is cloned: the
lists above are read from GitHub at a pinned commit, the way the public board list is read today.

## Decisions, 24 December

The owner asked for the open points to be decided for them. Each was weighed from three sides: the risk of a block,
the upkeep for one person, and speed.

1. SmartRecruiters: the search page is asked once a day at most, only to learn which companies have fitting jobs.
   Those companies are then read through the posting API that RADAR reads today. A 429 or 403 on that one request
   ends the search for good.
2. Telling the owner: the morning count and the 12 hour warning go on the dashboard and the admin page now. A daily
   mail is the better way, and it needs a permission that only the owner can give. It is written on the day the owner
   gives it, not before. No phone alert.
3. Jobs by Workable: Workable's documented XML feed is measured first, with one read. If it can be read as a stream
   and carries a country, it takes the place of the search, and only fitting jobs are stored. If not, one slow reader
   goes through the countries with a saved position.
4. Order: phases 1, 2, 7 and 8 come first, then a proof of 48 hours that starts at the first deploy. The proof counts
   fitting jobs per source per day, with Europe and the Gulf apart from India and remote. With 20 or more from Europe
   and the Gulf on both days, phase 6 is dropped. With fewer, one adapter is built, the one with the most boards
   first, and the proof runs again before the next.
5. Any 429 or 403 stops that source for 24 hours.
6. The admin page shows the database's size, so no step waits for a query run by hand. Nothing new is stored above
   450 MB.

Phases 3, 4 and 5 follow the proof, in that order, as far as the numbers ask for them.

## Phases

Each phase is one commit, pushed, with the gates green and a log entry.

### Phase 1: the missing boards

- Each board on the owner's list is asked once, one at a time with a pause, and the check stops at the first 429.
- A board that answers and is not held already becomes a line in `companies.ts` with its name, country and category.
- Dead boards are reported to the owner in the chat, not in the repo.
- Check: `seed.test.ts`; no board twice; the count of seeds before and after.

### Phase 2: read on time

- Seeds in Europe and the Gulf are read first whenever their last read is over 20 hours old. The imported list keeps
  its 25% share after them.
- A source with 3 failed reads in a row waits 12 hours, then 24, then 48. This comes from `scrape_logs`, with no new
  column.
- The requests that try a name as a board address get the pause that website reads have.
- Check: a unit test of the order with a stopped clock; the numbers before and after from `scrape_logs`.

### Phase 3: Jobs by Workable, Europe and the Gulf

- A few countries a run from the 29 asked for, one reader, the position kept in `source_state`.
- A 429 stops the read, keeps the jobs already read, honours `Retry-After`, and the source waits.
- The documented hourly XML feed is measured once. If it holds the same jobs it takes the place of the search.
- Check: `boards.test.ts` with a trimmed real response, a 429 in the middle of a read, and a run that goes on from
  the saved position.

### Phase 4: SmartRecruiters' search

- A board `smartsearch`: one phrase per role and country, a few phrases a run, the position saved. The country code
  and the title rule filter the hits, and a job is read in full only when it passes.
- Check: a trimmed real response; no paging is asked; a 429 stops it.

### Phase 5: Personio, Teamtailor and names from feeds

- Personio `.com` beside `.de`. Teamtailor's regional hosts in discovery.
- Names are tried on Lever EU, Recruitee and Personio as well, and Arbeitnow's employers join the queue. A board is
  kept only when it answers and the company matches.
- Check: `ats.test.ts`, `run.test.ts`, `adapters.test.ts`.

### Phase 6: new adapters and boards

- JOIN, Pinpoint, Homerun and Manatal as company adapters. Landing.jobs, Berlin Startup Jobs and The Hub as boards.
- Their board addresses come from the open list at a pinned commit, by the import that exists.
- One migration, the next free number, adds the provider names to the check constraint. It has a ROLLBACK block and is
  run on local docker only. The owner gets a one-file command for the server.
- Check: a test per adapter with a trimmed real response, `npm run test:migrations`.

### Phase 7: ranking and reasons

- The years rule in full: the lowest asked is 2 or less and the highest 4 or less.
- "No sponsorship", "must have the right to work", nationals only and clearance push a job down with that reason.
- A language is looked for in the description too.
- Pay under INR 80,000 a month pushes a job down. Pay that is not stated does not.
- Every pushed-down job shows its reason, and the owner can bring it back.
- An alias list per user, kept with the user's settings, so one employer under two names counts once. The match for
  "already applied" stays on name, title and link together.
- A job with no vector is scored by keywords, so the free embedding quota never hides a job.
- Check: unit tests for each rule, each seen to fail once; the dashboard in a browser on a laptop and a phone size.

### Phase 8: health and the morning count

- The admin sources page shows each source's position, failures in a row and next read.
- The dashboard says how many fitting jobs came since yesterday morning and from which source.
- The quiet warning comes at 12 hours, and when a cron has missed its turn.
- Check: Playwright on the admin page and the dashboard; `/api/health`.

### Phase 9: proof

- 24 hours untouched, then the table of jobs per run and per source and the failures.
- 30 new matches looked at by hand. Under 20 true fits, the filter is fixed and the look repeated.
- The before and after table, `/code-review`, `/security-review`, the report.

## Risks, and what the owner decides

1. The live database is the owner's. This plan adds boards through the seed list, which the pipeline inserts by
   itself, and needs one migration that the owner applies. The before numbers need two read-only queries on the
   server, which the owner runs.
2. `api.smartrecruiters.com/robots.txt` says `Disallow: /`, though SmartRecruiters' own docs call the posting API
   public data. RADAR reads that API today. The search page has no robots file and is undocumented. The plan keeps the
   requests few and stops at a 429. The owner can say no to phase 4.
3. RADAR has no outgoing message today, only the dashboard. Phase 8 puts the count and the warning there. A mail or a
   phone alert is a new channel and waits for the owner's word.
4. Greenhouse answered 429 to a first request from this laptop on 24 December. The check of phase 1 is slow and may
   take more than one sitting.
5. The database was over its plan's size on 13 December. New jobs are held as the others are, and the size is read
   before and after.
