# RADAR for every account: what is left, in phases

25 December 2026. The owner asked what keeps RADAR from working for any person, any role and any place, and then
asked for everything that can be done without them, with a list of what is left for them at the end.

## What was asked, in the owner's words

1. "abhi tk production ke liye radar me kya kya kami hai ki koi bhi users use kr paye koi bhi role ke liye aur koi
   bhi location and all sbke liye"
2. "poora staructure me kya kya baki hai mere bina jo jo poora kr skti ho kaam kr lg jao"
3. "plan fir phases me with research of skills and mcps and config krke"
4. "mere bina jo kch kr pao sb kro aur mere liye jo bache last me bata dena"
5. "aur playwright ka use kr skti ho"

## What the code says today

| Gap                                                                   | Where                            |
| --------------------------------------------------------------------- | -------------------------------- |
| Home is India for every account: "abroad" means outside India         | `discovery/filters.ts`, `geo/`   |
| One pay floor in rupees, and a US citizenship rule, for every account | `vault/filters.ts`, `filters.ts` |
| Only software, data and AI titles are stored                          | `scraper/utils.ts`               |
| Sources lean to India and to US and European tech boards              | batch 17, phases 3 to 7          |
| Personal AI work can fall back to the server's key                    | batch 16                         |
| A phone shows the first job card far down the page                    | batch 15, phases 3 to 5          |
| Forms, Recon and Preferences still take India as everyone's home      | `apply/`, `scout/`, settings     |

## Tools

- Installed and used: Context7 (library docs before new API use), Playwright (site tests, screenshots at 1366 and
  360 px), the humanizer and the validator loop (commit messages, interface text), systematic-debugging,
  verification-before-completion, supabase-postgres-best-practices (any migration), frontend-design and
  better-layout (phone Discovery), `/code-review` and `/security-review` at the end.
- Searched on skills.sh for job scraping, locale and currency, and own-key model access. The matches have 12 to 351
  installs and none does what the repo does not do already. None was installed.
- `C:\Users\DELL\Favorites\github_skills\INDEX.md` was read: its skills are for interface work and are installed.
- No new MCP server is needed. The phone is not on USB today, so mobile-mcp waits.

## Phases

Each phase ends with `npm run check`, `npm run test:site`, a log entry, one signed commit, a push and a watched
deploy. Each new test is seen to fail once.

1. **Home country.** The country from onboarding is the account's home. Discovery's lanes, the Vault's own saves
   and the country check read "abroad" against it. The pay floor in rupees holds for a home in India only, the US
   citizenship rule not for a home in the USA. India stays the home when the country is unknown, so nothing changes
   for accounts of today.
   What this left out was found on 28 December and is done in four steps: the answers on a form, Recon, the country
   in onboarding and Preferences, and the names in the tour. The owner's own answers are compared word for word with
   the code before.
2. **Roles.** A title is stored when it fits the roles some account chose, beside the list of today. Measured on
   stored titles first, so the database does not grow blind.
3. **Sources, the sure parts of batch 17.** Personio `.com`, Teamtailor's regional hosts, Jobs by Workable for
   Europe and the Gulf with a saved position, a way on the card to bring back a job a rule holds.
4. **Batch 15, what needs no phone.** The header pills (option 1, as told twice), phase 2c, the phone Discovery
   layout, the tests of phase 5. Checked in Playwright at 360, 390 and 412 px.
5. **Batch 16, the account's own key.** Its own plan in `docs/batch-16-plan.md`, as its brief asks. Its brief
   says to start after batch 15. The owner's "do all you can without me" is read as a yes to start once only the
   phone test of batch 15 is left.
6. **Reviews and the list for the owner.** `/code-review`, `/security-review`, scratch files deleted, and the
   list of what only the owner can do.

## What only the owner can do

- The test on the real phone (batch 15, phase 4).
- Server steps: applying a migration, a new value in `.env.production`.
- A yes before any real application is sent on an employer's site.
- The 48-hour count of batch 17: two read-only queries on the server.
