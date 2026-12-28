<div align="center">
<img src=".github/logo.svg" width="88" height="88" alt="RADAR logo">

<img src="docs/readme/00-boot.svg" width="100%" alt="RADAR boot sequence: clerk, supabase, pgvector, crawler, AI and 42 sources come online" />

![Next.js](https://img.shields.io/badge/Next.js-16-00FF41?style=for-the-badge&logo=nextdotjs&logoColor=black&labelColor=000000)
![React](https://img.shields.io/badge/React-19-00FF41?style=for-the-badge&logo=react&logoColor=00FF41&labelColor=000000)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-00FF41?style=for-the-badge&logo=typescript&logoColor=00FF41&labelColor=000000)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-00FF41?style=for-the-badge&logo=supabase&logoColor=00FF41&labelColor=000000)
![pgvector](https://img.shields.io/badge/pgvector-vectors-00FF41?style=for-the-badge&labelColor=000000)
![AI](https://img.shields.io/badge/AI-Anthropic%20·%20Gemini%20·%20Grok-00FF41?style=for-the-badge&labelColor=000000)
![cron](https://img.shields.io/badge/crontab-4%20routes-00FF41?style=for-the-badge&labelColor=000000)

</div>

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="https://shailesh-stats.vercel.app/api/plate?name=repo&amp;repo=radar&amp;theme=dark&amp;w=m">
  <source media="(max-width: 600px)" srcset="https://shailesh-stats.vercel.app/api/plate?name=repo&amp;repo=radar&amp;theme=light&amp;w=m">
  <source media="(prefers-color-scheme: dark)" srcset="https://shailesh-stats.vercel.app/api/plate?name=repo&amp;repo=radar&amp;theme=dark">
  <img src="https://shailesh-stats.vercel.app/api/plate?name=repo&amp;repo=radar&amp;theme=light" width="100%" alt="Commits per week and languages for RADAR, drawn live from GitHub.">
</picture>

## `▌SYSTEM://00` — THE MISSION

RADAR is a job-intelligence engine that runs 24/7. It finds the jobs, fills in the forms and keeps track of the replies.

```diff
+ finds jobs from 42 sources and every funded startup it can discover on StartupMap and YC's hiring list
+ checks that a posting is still open before it goes into your Vault
+ scores each job against your resume, 0–100
+ saves 80%+ matches to your Vault by itself
+ rewrites your resume, honestly, for 50–79% near-misses (on your own AI keys)
+ fills each application in one click (↯ HACK) and reads recruiter replies from Gmail
- applying by hand
```

---

## `▌SYSTEM://01` — DISCOVER · funded startups, found politely

<img src="docs/readme/01-discover.svg" width="100%" alt="Discovery: StartupMap sitemap and startup pages lead to each company's ATS board" />

Directories say **who** exists; each startup's own job links reveal **which ATS board** to read. RADAR obeys robots.txt,
names itself honestly, sends one request every 1.5s and pauses the moment a site says "slow down".

```text
src/lib/discovery/polite.ts       robots.txt parser + polite fetcher (Crawl-delay, pause on 429/403/503)
src/lib/discovery/startupmap.ts   sitemap · /jobs/<city>/engineering (your cities first) · JSON-LD + job links
src/lib/discovery/ats.ts          link → board: Ashby · Greenhouse · Lever · Workable · Teamtailor · Workday …
src/lib/discovery/run.ts          48h cadence · queue with retries · verifies guesses · links to `companies`
src/lib/discovery/targets.ts      your imports: a CSV (e.g. FundedStartupsDaily's export) or pasted websites
/api/cron/discover                runs it: 5 times a day (01:30, 05:30, 11:30, 17:30, 23:30 UTC)
```

---

## `▌SYSTEM://02` — INGEST · jobs through public APIs

<img src="docs/readme/02-ingest.svg" width="100%" alt="Ingest: ATS and job-board APIs feed jobs into Postgres, with a vector for each job" />

Every company is read from the feed its own careers page is built on, so the list is complete and a missing job means a
closed job. Tech titles are kept, and so are the titles of every other role an account has chosen. Unchanged jobs are
never re-embedded, and no single company can hold the run past 60 seconds.

```text
src/lib/scraper/adapters.ts   17 ATS adapters (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee,
                              Personio, Breezy, Teamtailor, Workday, Amazon, Eightfold, Rippling, BambooHR, Keka,
                              Darwinbox, micro1)
src/lib/scraper/boards.ts     12 boards (HN Who is hiring, Remotive, Remote OK, Arbeitnow, Himalayas, Jobicy,
                              4 Day Week, Jooble, We Work Remotely, Working Nomads, Hasjob, Jobs by Workable),
                              11 kinds of job-alert email, two search APIs
src/lib/pipeline/scrape.ts    least recently scraped first · upsert · embed changed · close missing · time caps
```

---

## `▌SYSTEM://03` — DATA · what lives in Supabase

<img src="docs/readme/03-supabase.svg" width="100%" alt="Data: the Supabase tables RADAR writes to" />

```diff
+ 001–002  core tables, 1024-d vectors
+ 003      every provider, the server-side Vault (match_scores.status), pipeline_runs
+ 004      target roles
+ 005      more boards, C2 · OPS stages, tailored_resumes (OVERCLOCK)
+ 006      resume version per application, gmail_links, ops_events
+ 007      Teamtailor, discovery queue, jobs.verified_at, Vault bar 80, auto-OVERCLOCK
+ 008      portfolio: your links and the projects you built
+ 009      Eightfold, We Work Remotely, Working Nomads; the Application Kit (answers forms ask for)
+ 010      ZERO-DAY: the daily queue of applications the extension fills
+ 011      Hasjob, Indeed alert emails, JSearch, Google Jobs
+ 012      LinkedIn and Welcome to the Jungle alert emails; reopened jobs come back
+ 013–014  job search moves into Postgres (pgvector); Gemini vectors, 768-d
+ 015–016  COACH answers
+ 017–020  Rippling, BambooHR, 4 Day Week, micro1, OpenTrain, iimjobs, Shine
+ 021      job_vectors: one vector table; the older vector columns are dropped
+ 022      a board that answers 404 for a week is retired, and the company is looked up again
+ 023–025  a posting found closed stays closed; the resume as data; the answers of every sent form
+ 026–030  closed jobs give their space back; faster reads of vectors and Discovery (029 is written, not applied)
+ 031–033  how old a posting may be; pay by the month and by the hour
+ 034–035  moving an account to a new sign-in; closed jobs leave every list in one statement
+ 036–040  sources and daily counts per account; plans; row level security; your own AI keys
+ 041–047  remembered answers; Recon; Gmail drafts; the audit log; most years of experience
+ 048–049  AI keys for many providers, in your order; the queue behind a Yes in Recon
+ 050–053  Jobs by Workable; open questions; the outreach log; where each application came from
```

Run them **in order** in the Supabase SQL editor. Each is safe to re-run, and a feature whose migration is missing
degrades gracefully. Every table: [`docs/database.md`](docs/database.md).

---

## `▌SYSTEM://04` — MATCH · one number, zero guesswork

<img src="docs/readme/04-match.svg" width="100%" alt="Match: scoring jobs against your resume" />

```text
similarity = cos(resume, job)                     # gemini-embedding-001 · 768-d · pgvector, every open job
meaning    = clamp((similarity + shift - 0.59) / 0.17) × 100   # shift fits the band to your resume, ±0.03 at most
skills     = |yours ∩ job's| / |job's| × 100

score  = 0.6 × meaning + 0.4 × skills          # skills weigh less when the job lists one or two
         # meaning alone when the job or your profile lists no skills
score += 10   title contains one of your target roles
score +=  6   startup   |  +3 growth company
score +=  5   in one of your cities   |  +3 remote, and you want remote
score -= 10   remote you did not ask for   |  -25 anywhere else
score +=  5   posted in the last 4 days   |  -5 after 45 days  |  -10 after 90
score +=  5   entry-level role and you have 2 years or less
score +=  6   senior role and you have 5 years or more
score  = min(score, 100)                       # what follows comes off after this cap
score -= 40   asks 5+ years and you have fewer than 4
score -= 25   asks 3-5 years and you have fewer than 2   |  -10 with 2
score -= 25   a senior title and you have fewer than 3 years
score -= 40   a staff title and you have fewer than 6 years
score -= 25   entry-level role and you have 3 or 4 years   |  -40 with 5 or more
score -= 15   asks 1-3 years and you have 6 or more
score  = round(max(score, 0))
```

Of the rules about years, at most one applies to a job. With Worldwide among your places, no place costs a point.
80 and up goes to the Vault, 50 to 79 to OVERCLOCK, and a role that asks for clearly more years than you have never goes
to the Vault by itself.

**Max experience required** in Settings (any, or up to 1, 2 or 5 years) hides jobs that ask for more. They are counted
under HIDDEN BY FILTERS in Discovery, RADAR never saves, tailors or queues them by itself, and Recon's inbox leaves them
out. At 1 or 2 years it also hides Senior, Lead, Manager and similar titles.
→ `src/lib/discovery/max-years.ts` · `src/lib/experience.ts`

---

## `▌SYSTEM://05` — VAULT · nothing enters unverified

<img src="docs/readme/05-vault.svg" width="100%" alt="Vault: apply links are verified before a job is saved" />

ATS feeds only list open roles. A job-board posting has its apply link opened first: a 404, a bounce to the home page
or "no longer accepting applications" keeps it out. A page that cannot be read is never treated as closed. Those
postings are opened again four times a day, and one that has closed **leaves the Vault**.
→ `src/lib/pipeline/verify.ts`

---

## `▌SYSTEM://06` — OVERCLOCK · honest resume tailoring

<img src="docs/readme/06-overclock.svg" width="100%" alt="OVERCLOCK: tailoring a resume for a near-miss job" />

For 50–79% near-misses, an AI rewrites your resume for that one job using only what is already true. It lists the
gaps and projects the new score with the same scorer as a scan. Pick any provider; every other configured one is an
automatic fallback:

```bash
AI_PROVIDER=gemini            # gemini | groq | anthropic | grok — who writes first
GEMINI_API_KEY=…              # free tier on a no-billing AI Studio project; GEMINI_MODEL (default gemini-3.8-flash)
GROQ_API_KEY=…                # free plan; GROQ_MODEL (default openai/gpt-oss-120b)
ANTHROPIC_API_KEY=…           # optional ANTHROPIC_MODEL (default claude-opus-5)
XAI_API_KEY=…                 # optional XAI_MODEL       (default grok-4.7)
```

With `byo_keys` in `RADAR_FLAGS`, every account can add its own keys under Settings › AI keys: Groq, Google Gemini,
OpenRouter, Anthropic, OpenAI, Mistral, DeepSeek, Together AI, Cerebras, xAI, or any server with an OpenAI-style API
behind a public https address. RADAR asks them in the account's own order and moves on when one is out of quota, busy or
too slow. With the flag on, nothing done for one account runs on the server's keys: `GEMINI_API_KEY` makes the vectors
of the shared job pool and nothing else, and an account without a key is asked to add one. Keys are sealed with
AES-256-GCM (`RADAR_KEY_ENC_KEY`).

→ `src/lib/ai/route.ts` · `src/lib/ai/tailor.ts` · `src/lib/autopilot/overclock.ts`. Auto-OVERCLOCK runs four times a day,
up to the daily cap you set in Preferences.

---

## `▌SYSTEM://07` — HACK · one click, the form opens filled

<img src="docs/readme/07-hack.svg" width="100%" alt="HACK: the form opens filled, every question answered, and it is sent after 60 seconds unless you hold it" />

**↯ HACK** on any card (with the **RADAR · Auto-Fill** extension, [`extension/`](extension/README.md)) opens the form
already filled: your facts in about a second, then every question answered (Yes/No, dropdowns, Location, written
answers through HUMANIZE), even on forms RADAR cannot read ahead (Ashby, company sites: the tab reads them), your PDF
attached. A complete form is sent after 60 seconds unless you press HOLD, and one with a declaration in
it (the right to work, a consent) waits for SEND NOW; the employer's confirmation logs it in
C2 · OPS.

**INFILTRATE ▸** is the same run step by step: the tailored CV, then **FORM://INTERCEPT** (RADAR reads the posting's
real form, fills it from your profile and Application Kit and drafts the rest in your voice) for you to review and edit,
then the form. **INFILTRATE ALL** walks the whole Vault. Without the extension, the RADAR FILL bookmark fills the form
from the clipboard and you send it yourself. → `RunPanel.tsx` · `src/lib/apply/`

---

## `▌SYSTEM://08` — TRACK · replies move the board

<img src="docs/readme/08-track.svg" width="100%" alt="Track: Gmail replies move C2 OPS stages" />

A read-only Gmail link classifies recruiter replies (rejection, assessment, interview, offer) and moves each application
through **C2 · OPS**. Of a reply RADAR keeps the subject line, the sender and what it means, never the text, and the
token is sealed with AES-256-GCM.
→ `src/lib/integrations/gmail.ts` · `src/lib/crypto.ts`

Recon (internal name: scout) runs your saved searches by itself every few hours and puts what they find in an inbox at
`/recon`, linked from the dashboard with a count of new jobs. A search can ask for job titles, places, a lowest match
score, at most so many years of experience (2 unless you change it), remote, a visa or relocation for jobs abroad, a
lowest yearly pay and AI companies only. Every run looks at the last 7 days of matches that are not in the inbox yet.
When you edit a search, the inbox hides what it now leaves out and says how many. The list is on the left and the
selected job on the right (on a phone it opens over the list). Y says yes, N no, L later, J and K move.
A yes answers at once: the job goes to your Vault and to the top of the list, the Recon worker tailors its resume and
writes its cover letter while you go on, and when it is ready ↯ HACK opens the form from there. A try that fails is
repeated up to three times, and then the card says why. It has two looks, Night Ops and Classified Dossier, chosen on
the page or in Preferences: `src/components/recon`, pictures in `docs/screenshots/recon`. It sits behind the
`scout` flag. → `src/lib/scout/scout.ts` · `src/lib/scout/yes.ts` · `scripts/recon.ts` (pm2 app
`radar-recon`)

---

## `▌SYSTEM://09` — SCHEDULE · the loop that never sleeps

<img src="docs/readme/09-schedule.svg" width="100%" alt="Schedule: the routes on the server crontab and a manual GitHub Action" />

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': {'lineColor': '#00ff41', 'fontFamily': 'monospace'}}}%%
flowchart LR
  subgraph D["/api/cron/discover · 5× a day"]
    SM["StartupMap"] --> Q[("discovery queue")]
    YC["YC hiring list"] --> Q
    HN["HN Who is hiring"] --> Q
    HW["Hiring Without Whiteboards"] --> Q
    IM["your imports"] --> Q
    Q --> FB{"ATS board<br/>verified?"}
  end
  FB -- yes --> CO[("companies")]
  subgraph P["/api/cron · every 3 h"]
    CO --> SC["scrape"] --> EM["embed"] --> MA["match"] --> GT{"posting<br/>live?"}
  end
  GT -- "≥ 80" --> VA[("Vault")]
  subgraph A["/api/cron/autopilot · 4× a day"]
    RV["re-check Vault"] ~~~ GM["Gmail → OPS"] ~~~ OC["auto-OVERCLOCK"]
  end
  VA --> RV
  OC -- "projects ≥ 80" --> VA
  classDef act fill:#00ff41,color:#000,stroke:#00ff41
  classDef store fill:#000,color:#00ff41,stroke:#00ff41
  classDef gate fill:#2a0000,color:#ff6b6b,stroke:#ff6b6b
  class SM,IM,SC,EM,MA,RV,GM,OC act
  class Q,CO,VA store
  class FB,GT gate
```

---

## `▌RULES OF ENGAGEMENT`

```diff
+ robots.txt is law: disallowed paths (every directory's /api) are never requested
+ an honest bot name, one request at a time, a 24h pause after 429 / 403 / 503
+ official feeds and APIs first: ATS boards, Jooble
- no LinkedIn or Indeed scraping, and your logins are never used
- no fake browsers, rotating IPs or CAPTCHA solving
- FundedStartupsDaily is not scraped (its Terms forbid it): import its licensed CSV export instead
+ a complete form waits 60 seconds before it is sent, HOLD stops it, and a declaration waits for SEND NOW
```

---

## `▌BOOT SEQUENCE` (local)

```bash
git clone https://github.com/SHAILESH-RS-UPADHYAY/radar && cd radar
npm install
cp .env.example .env.local                              # fill in the keys (table below)
npm run dev                                             # http://localhost:3000
curl -X POST http://localhost:3000/api/cron/discover     # first fill (locally no secret needed)
curl -X POST http://localhost:3000/api/cron
```

Then run migrations **001 → 053** in Supabase. Sign up,
upload your resume, pick roles and cities, and press **SCAN NOW**.

## `▌DEPLOY`

RADAR runs on one server under pm2. A push to `main` runs CI, and only when it passes does `deploy.yml` pull, build
and restart that commit (it puts the previous commit back when the build or the health check fails). Environment
values live in `.env.production` on the server, **without quotes**.

| Variable                                                                                   | Needed      | From                                                                             |
| ------------------------------------------------------------------------------------------ | ----------- | -------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` · `CLERK_SECRET_KEY` · `CLERK_WEBHOOK_SIGNING_SECRET`  | ✅          | Clerk dashboard (webhook: `https://<domain>/api/webhook/clerk`)                  |
| `NEXT_PUBLIC_SUPABASE_URL` · `NEXT_PUBLIC_SUPABASE_ANON_KEY` · `SUPABASE_SERVICE_ROLE_KEY` | ✅          | Supabase → Project Settings → API                                                |
| `GEMINI_API_KEY`                                                                           | ✅          | aistudio.google.com: job vectors, and all AI with `byo_keys` off                 |
| `CRON_SECRET`                                                                              | ✅          | any long random string (`openssl rand -hex 32`); without it every run is refused |
| `AI_PROVIDER` + `GROQ_API_KEY` / `ANTHROPIC_API_KEY` / `XAI_API_KEY`                       | AI          | optional: who writes OVERCLOCK first (Groq is free); the others become fallbacks |
| `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` · `GMAIL_TOKEN_KEY`                            | Gmail link  | Google Cloud OAuth (redirect `https://<domain>/api/gmail/callback`)              |
| `NEXT_PUBLIC_SITE_URL`                                                                     | recommended | your public URL                                                                  |
| `JOOBLE_API_KEY`                                                                           | optional    | more job-board reach                                                             |

- **Crons:** the server's crontab runs the loop (`CRON_TZ=UTC`). Each line calls `/home/ubuntu/radar-cron.sh <route>`,
  which sends `Authorization: Bearer $CRON_SECRET` to `http://localhost:3000/<route>`:

  ```text
  30 1,5,11,17,23 * * *          /api/cron/discover
  30 2,5,8,11,14,17,20,23 * * *  /api/cron
  30 3,9,15,21 * * *             /api/cron/autopilot
  5,25,45 * * * *                /api/cron/embed
  ```

  `.github/workflows/radar-cron.yml` runs discover, cron and autopilot once on demand (secrets `RADAR_URL`,
  `CRON_SECRET`). The old Vercel deployment has no crons and sends every visit to radar-jobs.tech.

- **Clerk:** sign-in URLs are set in code. For a login that never hops through `*.clerk.accounts.dev`, use a Clerk
  production instance on your own domain.
- **Health:** `GET /api/health` shows `pipeline.stale: false` when the loop is alive.

## `▌LAYOUT`

```text
src/
  proxy.ts                  Clerk session gate
  app/
    page.tsx                landing (+ a live JD-terminal demo)
    (site)/                 /system · /protocol · /architecture · /privacy · /terms
    (dashboard)/            DISCOVERY · VAULT · OVERCLOCK · C2 · OPS, onboarding, settings
    api/                    match · dashboard · jobs/:id · vault · ops · overclock · apply/prepare · gmail
                            discovery · settings · cron/discover · cron · cron/autopilot · health · webhook/clerk
  lib/
    discovery/              polite crawler, StartupMap, ATS detection, imports, orchestrator
    scraper/                ATS + board adapters, seeds, htmlToText, skills
    pipeline/               scrape, match, verify, cron auth
    ai/                     embeddings, matcher, tailoring, whose AI key answers first (route.ts, providers.ts)
    net/                    requests to addresses a person typed: public https only
    apply/                  read a posting's form, answer it, the fill packet, the RADAR FILL bookmark
    extension.ts            the page side of the RADAR · Auto-Fill extension
    jd.ts                   job description → coloured terminal lines
    gmail.ts · crypto.ts    Gmail sync, AES-256-GCM
    overclock.ts            OVERCLOCK core + auto-OVERCLOCK
  components/               dashboard (cards, JobTerminal, RunPanel), hud, site, settings
extension/                  RADAR · Auto-Fill (Chrome, Manifest V3): one-click apply: every question answered, sent after 60 s unless you hold it
supabase/migrations/        001 … 053
docs/                       architecture · database · adding a source · readme/ (these panels)
```

## `▌COMMANDS`

| Command                       | Does                                |
| ----------------------------- | ----------------------------------- |
| `npm run dev`                 | dev server                          |
| `npm run check`               | typecheck + lint + tests            |
| `npm run test:extension`      | the extension, in a real Chromium   |
| `npm run test:site`           | a build, then RADAR's own pages     |
| `npm run build`               | production build                    |
| `node docs/readme/render.mjs` | re-render the terminal panels above |

<div align="center">

```text
[ OK ] all systems nominal · RADAR is hunting while you sleep
```

</div>
