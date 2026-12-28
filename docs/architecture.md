# Architecture

## Components

| Piece                   | Role                                                                                                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js app (`src/app`) | UI pages and API route handlers, on the Oracle server                                                                                                                         |
| Clerk                   | Authentication. API routes call `auth()`; the browser sends a fresh session token on every API call (`src/lib/hooks/use-api.ts`)                                              |
| Supabase Postgres       | Companies, jobs, user profiles, match scores (the Vault), logs. Accessed server-side with the service-role key                                                                |
| pgvector                | One Gemini vector per job (`job_vectors`) and per resume; similarity search runs inside Postgres                                                                              |
| RADAR · Auto-Fill       | Chrome extension (`extension/`): opens a match's application form filled with the answers from `POST /api/apply/prepare`; sends a complete form after 60 s unless you hold it |

## Pipeline

Four routes, each time-boxed and resumable, all behind `Bearer CRON_SECRET`. The server's crontab runs the loop
(the README lists the times), and the GitHub Actions workflow runs the first three on demand. The fourth, `/api/cron/embed`, makes the vectors
of new jobs every 20 minutes.

```
/api/cron/discover                  src/lib/discovery/run.ts
│  StartupMap every 48h: robots.txt → sitemap → /jobs/<city>/engineering (your cities first, cursor)
│  queue (discovered_companies): startup page → job links → ATS board (gh_jid / Teamtailor verified)
│  YC every 48h: yc-oss hiring.json (one static file) → queue, your cities / remote first, then India
│  HN every 48h: ATS links companies post in the last six "Who is hiring?" threads (official API)
│  Hiring Without Whiteboards every 48h: the MIT-licensed list of ~765 companies with careers links
│  your imports and listed companies: homepage → careers page → ATS board; none found → board guessed from the
│    name, accepted only with proof (Ashby names the website; Greenhouse/Lever/Workable name the company)
│  not crawled: VC portfolio boards on Getro (Accel, Blume) — Getro's terms forbid crawling
└─ new companies → companies table   (then scraped like any other)
```

```
/api/cron  (scrape → match → verified auto-vault)
│
├─ runScrape()                      src/lib/pipeline/scrape.ts
│    ensureCompaniesSeeded()        sync companies table with src/lib/scraper/companies.ts
│    for each company (8 parallel, least-recently-scraped first, time-boxed):
│      scrapeCompany()              src/lib/scraper/adapters.ts → one adapter per ATS/board
│      upsert jobs                  keyed by (company_id, external_id)
│      embed new/changed only       sha1 content_hash; unchanged jobs are not re-embedded
│      close missing jobs           closurePolicy(): ATS feeds after two misses (10 h); boards and search APIs
│                                   after 5 days unseen, alert emails after 21, unless a link check proved
│                                   them open; quota-limited APIs (Jooble) run once or twice a day
│    alert emails                   src/lib/scraper/alert-email.ts: Indeed, LinkedIn, Welcome to the Jungle
│
└─ matchAllUsers()                  src/lib/pipeline/match.ts
     for each user with a resume/profile:
       similarity to every open job, in one call (pgvector)
       computeMatchScore()          src/lib/ai/matcher.ts
       upsert match_scores          status is preserved
       score ≥ vault_min_score and status = 'new'
         → gateForVault(): job-board postings get their apply link opened; closed ones are deactivated
         → status = 'saved', auto_saved = true
```

```
/api/cron/autopilot                 every 6 hours, after the pipeline
├─ reverifyOpenMatches()            src/lib/pipeline/verify.ts   Vault, then Discovery by score: board pages RADAR
│                                                                may open (never LinkedIn, Indeed or search APIs'
│                                                                sites), or the employer page a board led to
├─ retire / reviveReopenedMatches() closed postings leave both lists; reopened ones come back
├─ syncAllGmail()                   src/lib/integrations/gmail.ts recruiter replies → ops_events → C2 · OPS stage;
│                                                                an application RADAR never saw is opened from mail
└─ autoOverclockAll()               src/lib/autopilot/overclock.ts opt-in, daily cap, 50–79% matches → tailored CV
```

A run that hits the time limit stops cleanly; the next run starts with the companies that were skipped.

## Match status lifecycle

```
new ──save/auto-vault──▶ saved ──apply──▶ applied
 │                        │                  │
 └──── dismiss ───────────┴── remove ──▶ dismissed      applied ──back──▶ saved
```

`dismissed` rows are never promoted again, so removing a job from the Vault is permanent.

## Scoring

`score = 0.6 × vector + 0.4 × skills`, then adjustments:

- **vector**: cosine similarity stretched from `[0.59, 0.76]` to `[0, 100]` (`RADAR_SIM_FLOOR_V2` / `RADAR_SIM_CEIL_V2`),
  after the resume's own shift (`resumeShift` in `src/lib/ai/embeddings.ts`)
- **skills**: share of the job's listed skills you have, after alias normalization. When the job or the profile lists
  no skills the score is the vector part alone, so a vague non-tech posting cannot outrank a real partial match.
  Profiles without confirmed skills use the skills found in the resume.
- **target role**: +10 when every word of one of your target roles (`user_profiles.current_role`, comma-separated)
  appears in the job title, ignoring seniority words
- **seniority**: −30 for 5+ yr roles below 4 yrs of experience, −15 for 3–5 yr roles below 2, +5 for entry-level roles
- **location**: +5 in one of your cities, +3 remote when you asked for remote, −10 remote otherwise, −25 elsewhere
- **freshness**: +5 for postings from the last 4 days, −5 after 45 days, −10 after 90; no date, no change
- **auto-vault gate**: a role the seniority rule marks down (5+ yrs below 4, 3–5 yrs below 2) never enters the Vault
  by itself, however high it scores

## A Yes in Recon

```
Yes ──PATCH /api/scout/inbox──▶ queued ──radar-recon──▶ running ──▶ ready ──↯ HACK──▶ applied
                                  ▲                       │
                                  └── 20 s, 60 s, 180 s ──┴── failed (with the reason; Try again queues it)
```

The queue is four columns of `scout_items` (`tailor_state`, `tailor_at`, `tailor_tries`, `tailor_error`, migration 049).
The worker (`src/lib/scout/yes.ts`) looks every 2 seconds and tailors three jobs side by side. In each, the resume plan and
the cover letter are written at the same time, and the projected score is added afterwards. A job whose worker stopped
goes back in the queue when it starts again. The page asks for its yes list every 3 seconds while one is in work. Each
job logs `OVERCLOCK tailored` with the time of every step and `RECON ready`, `again` or `failed`.

## AI calls

Every call that writes (form answers, OVERCLOCK, coach notes, Recon, cover letters, the HUMANIZE passes) goes through
`completeJson()` in `src/lib/ai/tailor.ts`.

1. `withAccount()` (`src/lib/ai/route.ts`) loads the account's own keys from `user_ai_keys` when `byo_keys` is on.
2. `engines(task)` puts them in the account's order, the key pinned to the task first. RADAR's own keys are never on the
   list, the admin's account included. Without a key the call ends in a `no_key` error and the page shows `AddKeyPanel`.
3. The first engine starts. The next one starts when it fails, or when it has said nothing for 20 seconds (60 for an own
   key writing a resume or a letter). The first reply that fits the schema wins. A key that just failed goes last for a
   minute. Inside Gemini the models follow each other the same way: the next one starts after a failure or 45 silent
   seconds, and a model Google calls busy rests for five minutes.
4. Each result is written under its key in Settings ("last used", "last error") and logged as `AI served` or `AI failed`
   with provider, model and time, never the key.

Vectors: the job pool's are made with RADAR's own `GEMINI_API_KEY`, by the pipeline and by `/api/cron/embed`, which rests
after a 429 for as long as Google asks (at most 6 hours at a time). A resume and a form's questions are embedded on the
account's own Gemini key with the same model. Without one, jobs are matched by target roles and listed skills.

An address an account types for its own server goes through `publicRequest()` (`src/lib/net/public.ts`): https only, no
private, local, link-local or metadata address, the resolved address checked again when the connection opens, no
redirects, 2 MB and a time limit.

## Resilience

- The Supabase client times out requests after 25 s and retries transient failures: connection failures for every
  method, gateway errors and dropped connections for reads only (a write that may have landed is never repeated).
- Closed postings are left out of the top-K search, so they cannot crowd it.
- The Clerk webhook writes identity fields only (a late retry never resets preferences) and deletes the profile on
  `user.deleted`; every table tied to the account cascades, and the rows that name it without a
  foreign key (daily counts, audit log, old Clerk ids) are deleted with it.
- `GET /api/health` reports database and vector-index reachability for uptime monitors.

## City-aware companies

`/api/companies?cities=…` merges two signals: companies with open jobs whose location matches the
city (live evidence, with counts) and a hand-checked list of established offices
(`src/lib/geo/city-companies.ts`). Nothing else is shown, so small cities get short, accurate lists.
