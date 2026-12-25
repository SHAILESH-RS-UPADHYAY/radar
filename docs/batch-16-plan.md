# Batch 16 plan: the account's own key

25 December 2026. Everything RADAR does for one account runs on that account's own AI
keys. RADAR's own Gemini key makes the vectors of the shared job pool and does nothing else.

## What was asked

1. A table of every AI and embedding call and the key it uses.
2. Personal AI work on the account's keys only, in its order, the next key on a 429 or a server error.
3. The job pool's vectors stay on the server key, wait after a 429 and never fail a scan.
4. The resume vector on the account's key, or keyword matching when that key cannot make one, and the page says so.
5. Without a key every AI action shows one friendly panel with the free key pages.
6. No raw provider text or address on screen.
7. The accounts page shows who has a key saved and for which provider.
8. Tests for all of it.

## Audit: every call before this batch

Lines are those of commit `a694d28`. "Router" is `completeJson()` in `src/lib/ai/tailor.ts`: the account's own keys first,
then a server key. That server key was `GEMINI_API_KEY` for an account, and for the admin the whole server chain
(`GEMINI_API_KEY`, `GROQ_API_KEY`, `ANTHROPIC_API_KEY`, `XAI_API_KEY`) with `GEMINI_PAID_API_KEY` after a 429.

| Call                                           | What it does                                                | For      | Key before          | Key after                    |
| ---------------------------------------------- | ----------------------------------------------------------- | -------- | ------------------- | ---------------------------- |
| `src/lib/apply/answers.ts:1966`                | written answers of a form (HACK, ZERO-DAY, INFILTRATE)      | personal | router, then server | own keys                     |
| `src/lib/apply/answers.ts:1936`                | note to the hiring team                                     | personal | router, then server | own keys                     |
| `src/lib/apply/answers.ts:1950`                | cover letter a form asks for                                | personal | router, then server | own keys                     |
| `src/lib/apply/humanize.ts:232`                | HUMANIZE: the reviewer                                      | personal | router, then server | own keys                     |
| `src/lib/apply/humanize.ts:260`                | HUMANIZE: the rewrite                                       | personal | router, then server | own keys                     |
| `src/lib/autopilot/coach.ts:131`               | all seven COACH kinds                                       | personal | router, then server | own keys                     |
| `src/lib/autopilot/letter.ts:80`               | cover letter of OVERCLOCK and a Recon Yes                   | personal | router, then server | own keys                     |
| `src/lib/ai/tailor.ts:656` (`planTailoring`)   | the tailoring plan: button, auto-OVERCLOCK, Recon Yes       | personal | router, then server | own keys                     |
| `src/lib/ai/tailor.ts:662` (`structureResume`) | the resume read into its parts                              | personal | router, then server | own keys                     |
| `src/lib/pipeline/match.ts:371`                | the resume's vector: scan, Gmail sync, 3-hour pipeline      | personal | server Gemini       | own Gemini key or keywords   |
| `src/lib/ai/tailor.ts:710`                     | two vectors for the projected score                         | personal | server Gemini       | own Gemini key or no score   |
| `src/lib/apply/answer-bank.ts:64`              | vector of a question whose answer is kept (also the import) | personal | server Gemini       | own Gemini key or none       |
| `src/lib/apply/answer-bank.ts:125`             | vectors of a form's questions, to find kept answers         | personal | server Gemini       | own Gemini key or none       |
| `src/lib/ai/check.ts:43`, `:58`                | checks a new key, lists its models                          | personal | the key itself      | the key itself               |
| `src/lib/ai/embeddings.ts:270`                 | the pool's vectors, `/api/cron/embed` every 20 minutes      | shared   | server Gemini       | server Gemini                |
| `src/lib/pipeline/scrape.ts:535`               | the pool's vectors during a scrape                          | shared   | server Gemini       | server Gemini, pipeline only |

13 personal calls could use a server key: 9 after the account's own keys, and 4 always. No AI in: match scoring (plain
code on the vectors), the fact check of a tailoring, mail reading, Gmail drafts, Recon's search and the extension.

## Decisions

**The admin.** The brief makes no exception ("no longer a fallback for anyone's personal AI work"), so the admin's account
works like every other: own keys only. `GEMINI_PAID_API_KEY` is read nowhere any more.

**The resume vector.** Every job vector is made by `gemini-embedding-001` with 768 numbers. A distance between vectors
of two models means nothing, so only a vector from the same model may be compared with the pool. RADAR
asks only Google for that model, with the same settings as for the pool. So:

- An account with a Gemini key gets its resume vector from that key.
- An account with other keys only is matched by keywords: the target role in the title, and the listed skills it has.
  The rest of the score (years, place, freshness) stays the same. The scan, the job's reason line and Settings say so.
  A job that lists no skills never enters the Vault this way.
- Embedding the whole pool a second time with each account's model was left out: every open job again for
  every account and model, on the account's quota.
- A vector already stored came from the same model, so it stays and nobody is moved to keywords by this batch.
- A Gemini key that is at its limit fails the scan with that reason. Scoring by keywords for an hour would move jobs in
  and out of the Vault.

**A scan without any key** does not start, as the brief asks. The pipeline goes on scoring the account every 3 hours from
its stored vector or by keywords, which costs no AI, so Discovery still has jobs to look at.

**Outside an account.** With `byo_keys` on for everyone, a call that forgot to name its account gets no key at all.

**The pool during a scan.** A scan or a Gmail sync reads a few sources first. It no longer makes vectors for what they
bring: those jobs are scored by their title until the embed job reaches them.

**No migration.** Nothing new is stored.

## Phases

1. This plan and the table.
2. Server: router, own vectors, keyword matching, the pool's rest after a 429, typed errors, accounts page. Checked with
   vitest: `src/lib/ai/own-key.test.ts` and the tests of what changed.
3. Screen: one panel (`AddKeyPanel`) in SCAN://LIVE and over any page, onboarding, Settings, privacy. Checked with
   `e2e/site/own-key.spec.ts`.
