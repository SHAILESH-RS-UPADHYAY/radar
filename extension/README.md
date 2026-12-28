# RADAR · Auto-Fill

One click in RADAR opens a job's application form **already filled**: your details, every question answered (written
answers, Yes/No buttons, dropdowns, search-and-pick boxes like Location) and your resume PDF. A complete form is sent
after 60 seconds unless you press HOLD. RADAR logs the application.

```text
RADAR card  ↯ HACK
   │  the form opens in a new tab at once
   ▼
form tab    ~1 s   your facts + PDF filled (name, email, phone, links, location, sponsorship, EEO): no AI needed
   │        then   RADAR's written answers arrive (drafted, then HUMANIZED) and fill in
   │        and    questions RADAR could not read ahead are read in the tab, answered by RADAR, filled
   │  RADAR://FILL panel: PREPARING → ANSWERING → READY · NEEDS YOU lists anything left
   ▼
you         check it while the 60 s clock runs: HOLD stops it, SEND NOW sends it
   │  the employer confirms (or you press ✓ I SUBMITTED IT)
   ▼
RADAR       C2 · OPS: applied, with the resume that went out
```

## Switching it off, closing it, resetting it

- **The icon** fills the page you are on with one click. On a tab RADAR already holds, a click opens a small panel:
  the ON/OFF switch, **↯ FILL THIS PAGE** and **RESET**. Off, a click opens that panel on any tab; RADAR opens no form and
  touches no page, ↯ HACK in RADAR says the extension is off, and the icon shows `OFF` until you switch it back on.
- **RADAR Settings → Application Kit** shows whether the extension is ON or OFF, and **TURN IT ON** there works too.
- **✕ in a form tab's panel** closes RADAR on that tab at any time: the panel goes, nothing more is filled or sent, and
  a running auto-send countdown stops. After an application is logged the panel offers **✕ CLOSE RADAR ON THIS TAB**, and the
  pages you open next in that tab get no panel.
- **RESET** (click it twice) lets go of every RADAR form tab and clears anything stuck: a ZERO-DAY switch left on, an
  adopted page that never got its answers. RADAR is on afterwards. Your resume PDF and the ZERO-DAY time stay.

## On any careers page

- **↯ FILL THIS PAGE (or Alt+Shift+R)** on a careers page RADAR did not open: RADAR takes that tab over, registers the job as
  one of yours and fills it the same way. Submitting it logs it in C2 · OPS, and replies from that company are tracked.
  LinkedIn and Indeed are never filled: their terms forbid automating them.
- **Workday**: RADAR presses Apply and picks its way in (your last application, else your resume, else manual), stops at the
  employer's sign-in or create-account page (the password is yours; RADAR never reads it), then fills each step, including
  Workday's pop-up dropdowns, and presses Save and Continue when a step has nothing empty. It stops at Review: Submit is yours.
- **A posting that is gone**: an error page says POSTING GONE in the panel and in RADAR, instead of leaving you with an empty tab.
- **Job boards that pass you on** (Adzuna, Jooble): their listing page is never filled. RADAR follows its Apply link in
  the same tab to the employer's form, and remembers where it led, so next time it opens there directly (and reads an
  ATS form ahead). A tab that an Apply button opens is RADAR's too.
- **It learns**: a question RADAR left empty that you answer yourself is learned when you press Submit (never
  passwords, OTPs, card or ID numbers), and every later form that asks it gets your words.
- **Sponsorship**: "Will you need visa sponsorship?" is answered Yes for a job outside India, No for one in India, and
  from your Application Kit when the posting does not say where.

## Install (2 minutes)

1. Chrome → `chrome://extensions` → switch on **Developer mode** (top right).
2. **Load unpacked** → pick this `extension/` folder.
3. Open RADAR (or reload it). **Settings → Application Kit** shows `EXTENSION://RADAR-AUTO-FILL · CONNECTED · ON`, and the
   cards in DISCOVERY and THE VAULT show **↯ HACK**.
4. Upload your resume once in **Settings → RESUME** in this browser: RADAR keeps the PDF here (never on its server) and
   attaches it whenever a job has no OVERCLOCK-tailored resume. The Kit shows `RESUME PDF IN THIS BROWSER`.

After changing a file here: `chrome://extensions` → RADAR · Auto-Fill → ⟳ reload, then reload the RADAR tab. Keep the
RADAR dashboard tab open while forms fill: it answers the questions the form tabs read.

## What it will and will not do

| Does                                                                                  | Never                                                                               |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| fills text, dropdowns (also React selects), search-and-pick boxes, radios, checkboxes | sends a form while a required question is empty                                     |
| presses Yes/No buttons, with the form's submission blocked while it does              | touches a CAPTCHA                                                                   |
| reads the questions RADAR could not read ahead, and gets each one its own answer      | runs in a tab RADAR did not open                                                    |
| attaches your resume PDF (tailored, else the one kept in this browser)                | fills LinkedIn or Indeed (their terms forbid automation)                            |
| keeps whatever is already in a field                                                  | fills a newsletter or search box: only the application form itself                  |
| waits for a form that opens late (an Apply button, a modal), up to 10 minutes         | sends anything anywhere: answers go from RADAR to your page                         |
| fills a form embedded in a frame, and each step of a multi-step form                  | logs an application the employer did not confirm, unless you press ✓ I SUBMITTED IT |
| lists the required questions still empty, with a jump to each                         | sends by itself while REVIEW BEFORE SEND is on, or after a CAPTCHA                  |

## ZERO-DAY (v1.3, DRY RUN)

`/autopilot` in RADAR picks today's jobs in your exact cities (no Workday or Amazon: they need an account), drafts each
form's answers and opens it in a background tab with `auto: { dryRun, consents }`. `fill.js` fills it, ticks only the
consent classes you pre-approved (arbitration never), then `preflight.js` checks the form:

| Check    | Parks the job when                                                        |
| -------- | ------------------------------------------------------------------------- |
| form     | no application form, not https, LinkedIn or Indeed                        |
| answers  | a required question is still empty                                        |
| resume   | the form has an upload field and no PDF is attached                       |
| CAPTCHA  | a visible widget or a challenge (an invisible reCAPTCHA is not one)       |
| account  | a password field                                                          |
| consent  | a required consent you did not pre-approve, or any arbitration agreement  |
| Submit   | none, or more than one                                                    |
| coverage | under 90% of RADAR's answers found their field on a form RADAR read ahead |

This build runs in **DRY RUN only**: a job that passes every check is marked READY and its tab closes; nothing is
submitted. A parked job keeps its tab open, listed in NEEDS YOU with the reason (and counted on the extension icon).
The KILL switch stops every tab at once. A daily alarm (your time) opens `/autopilot` when you turn it on.

## Where it works

| Form                                                       | How                                                                                                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Greenhouse (also boards that redirect to their own site)   | opened on Greenhouse's embed form; RADAR reads every question ahead and answers it by its field name                                      |
| Lever                                                      | opened on `/apply`; custom questions by their card ids                                                                                    |
| Ashby                                                      | opened on `/application`; its questions (Yes/No buttons, Location, custom text) are read in the tab and answered. Checked live on Cohere  |
| any other page (Workable, SmartRecruiters, company sites…) | your facts by label, then every question on the page read in the tab and answered                                                         |
| YC startups                                                | their jobs come through their ATS above. Work at a Startup's own form needs your YC login: open it, press its Apply, the note is answered |

Accounts (Workday, iCIMS sign-ups), CAPTCHAs, legal consents (agreements, arbitration) and questions your materials
cannot answer stay with you; the panel lists them.

## Files

| File              | Role                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`   | Manifest V3; permissions below                                                                                              |
| `background.js`   | service worker: opens the form tab, merges its answers as they arrive (session memory), injects `fill.js` into it           |
| `radar-bridge.js` | runs only on RADAR's own pages; relays between the page (`window.postMessage`) and the worker                               |
| `preflight.js`    | ZERO-DAY's checks before Submit: pure functions, also run by the repo's tests                                               |
| `fill.js`         | in the form tab: reads every question, fills it, asks RADAR about the unknown ones, the panel, watches for the confirmation |
| `popup.html/.js`  | the icon's panel: ON/OFF, fill this page, RESET (the worker does each one and returns the state)                            |
| `icons/`          | the radar mark, 16–128 px                                                                                                   |

The page side is `src/lib/integrations/extension.ts` (`useExtension`, `launchInExtension`, `armInExtension`, `onExtension`) and
`src/lib/apply/client.ts` (`oneClickApply`, `answerPageQuestions`, the resume PDF kept in the browser). Answers come
from `POST /api/apply/prepare` (`draft: false` for the instant facts; `fields` for questions read in the tab).

### Messages

| From → to         | Message                                           | Meaning                                                                  |
| ----------------- | ------------------------------------------------- | ------------------------------------------------------------------------ |
| RADAR → worker    | `launch {url, matchId, tailoredId, packet?}`      | open the form now (answers follow)                                       |
| RADAR → worker    | `arm {matchId, packet}`                           | answers for that tab, added to what it has (facts first, the AI's later) |
| RADAR → worker    | `arm {matchId, more: {id, packet or error}}`      | the answers to the questions the tab asked                               |
| RADAR → worker    | `arm {matchId, error}`                            | why there are no answers (before any) or a note (after some)             |
| RADAR → worker    | `adopt-failed {tabId, error}`                     | RADAR could not take the page you adopted: its panel says why            |
| form tab → worker | `packet`                                          | "what do I have?": the merged answers, their version, `more`, the state  |
| form tab → worker | `questions {id, fields}`                          | questions RADAR has not seen, relayed to the RADAR tab                   |
| form tab → worker | `filled {filled, needs, lines, labels}`           | relayed to RADAR, and to the page's panel from a frame                   |
| form tab → worker | `armed` · `submitted`                             | you pressed Submit · the employer confirmed it                           |
| form tab → worker | `release`                                         | ✕ in the panel: RADAR lets go of the tab                                 |
| worker → form tab | `radar-off`                                       | every frame stops for good (✕, OFF or RESET)                             |
| popup → worker    | `state` · `power {on}` · `reset` · `fill {tabId}` | the icon's panel                                                         |
| worker → RADAR    | `launched` · `filled` · `questions` · `applied`   | toasts; answer the questions; log the application                        |

## Permissions, and why

| Permission                    | Why                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------- |
| `storage`                     | `chrome.storage.session`: the open form tabs and their answers, in memory only              |
| `scripting` + `webNavigation` | put `fill.js` into the tab RADAR opened, after each page load and into its form frames      |
| host access `<all_urls>`      | an application form can be on any company's site; the worker still only enters RADAR's tabs |

## Privacy

Answers and the PDF travel from your RADAR tab to the form tab inside your browser. They are held in session memory
(gone when the browser closes, or when that tab closes) and never sent to a server by the extension. Questions read on
a form go to RADAR (your own account) to be answered, like the forms RADAR reads itself.

## Test

`chrome://extensions` → load it, open RADAR, press ↯ HACK on a Greenhouse, Lever or Ashby job and do
**not** submit: the panel should reach READY with the PDF attached, every question answered and Submit marked. A tab
you open yourself shows no panel.
