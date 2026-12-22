# Extension fix log

One entry per phase: what was checked or fixed, the root cause, the skills and MCP servers used, the test, what is still
open, and the commit. A commit cannot hold its own hash, so each entry's hash is written in by the commit after it.

## Batch 07 (extension 1.55.0 to 1.56.0)

### Setup · 2026-12-21

- `git fetch` and `git pull` on main: already up to date at `0a0a5b5`.
- Already installed and used: `humanizer`, `find-skills`, `systematic-debugging`, Playwright, and Chrome DevTools MCP as
  a plain MCP server (`chrome-devtools-mcp@latest`).
- `npx skills find` gave two skills. Both were read at their source before installing, and both are one markdown file
  with no scripts:
  - `content-script-developer`, from `shipshitdev/v0` (the `shipshitdev/skills` listing points there). MIT in its
    `plugin.json`. Its checklist (one panel root, shadow root, observers that are throttled, no host page styles) is what
    the panel is checked against.
  - `playwright-chrome-extension-testing`, from `alcyone-labs/agent-skills`. MIT in its front matter. Its fixture is the
    one `e2e/extension-power.spec.ts` already uses (persistent context, `--load-extension`, service worker wait).
- Chrome DevTools MCP plugin: `chrome-devtools-plugins` marketplace added and `chrome-devtools-mcp` 1.17.0 installed and
  enabled for this account. It loads in the next Claude Code session.
- Usage statistics are off two ways: `--no-usage-statistics` on the plain MCP server, and
  `CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS=1` in the account settings, because the plugin fixes its own arguments.
- `--autoConnect` is for phase 1 only, so it is not saved in any config. Phase 1 runs the same package's CLI with
  `--autoConnect --no-usage-statistics`.

### Phase 1a · the panel jumped to the top left · 2026-12-21

- Found while writing the phase 2 test, before the live check.
- Seen: a panel nobody had dragged moved to the top left corner and grew past the bottom of the window on any window
  resize, and since 1.55.0 also every time its tab was shown again. It also never moved off the form's Next button.
- Root cause: the panel's inline style starts with `all:initial`, so `host.style.left` reads `"initial"`. Three checks
  took any value there to mean "dragged" and placed the panel at `NaN`, which dropped its `right` and `bottom` and broke
  the `--top` value its height limit is worked out from.
- Fix: one `dragged()` check that reads the number (`parseFloat(host.style.left) >= 0`), used in all three places.
- Skills and MCP: `content-script-developer`, `playwright-chrome-extension-testing`, `systematic-debugging`.
- Test: "a panel left in its corner stays there when the window is resized or its tab is shown again". It fails on
  1.55.0 (the panel ends 748 px from the right edge) and passes now. `npm run check`: 595 passed. Playwright: 26 passed.
- Still open: the live check of batch 06 in the owner's Chrome (phase 1b) waits for remote debugging to be switched on
  at `chrome://inspect/#remote-debugging`.
- Commit: `9083a87`

### Phase 2 · NEEDS YOU and learning · 2026-12-21

- Seen: with several questions open the list showed about one row, and scrolling it could leave one question's label
  over the box of the question before it. That is how the scripting answer was saved as the containers answer on
  Bridgeway.
- Root cause: the log kept up to 200 px while the question list shrank to what was left, the label and its box were
  two loose rows with nothing tying them together, and a box did not say which question it belonged to.
- Fix: with questions open the log drops to three lines and the list takes the room, so all open questions show at
  once. Each question is one block with a yellow bar down its side. Long labels wrap to three lines. When the list has
  to scroll (a short window), a label stays over its own box until both are out of view. Each box also carries the
  question in its `aria-label`, so a tool that types for me reads "Answer to: <question>".
- Save on change and blur: already in 1.55.0 and covered by "a NEEDS YOU answer is saved on change and on leaving the
  box, not only on Enter". Kept as it is.
- Fixing a filled field in the form: only questions RADAR had left empty were learned, and only when the form was
  sent. Now a field RADAR filled and I then change (text, written answer, picker, dropdown) is learned when I leave it,
  under the same label, and the panel logs `learned your fix for "<label>"`. Passwords and ID numbers are never
  learned. A field I only look at teaches nothing.
- Skills and MCP: `content-script-developer` (label and box as one unit, no host page styles),
  `playwright-chrome-extension-testing`, `systematic-debugging`.
- Tests: "NEEDS YOU shows every open question, and a box is never on screen without its own label" (five questions,
  a 900 px window and a 430 px one) and "an answer RADAR filled that you correct in the form is learned when you leave
  the field". `npm run check`: 595 passed. Playwright: 28 passed.
- Still open: when an answer is accepted its row leaves the list and the rows under it move up. A tool that clicks by
  old screen coordinates can still land on the next question, so such a tool has to read the box's name first.
- Commit: `2e736ab`

### Phase 3 · wrong values in fields · 2026-12-21

Each line is what went wrong, its root cause, and the fix.

- Current CTC 4.5 (SPAN). The kit says 3.84, and answers taught on older forms still said 4.5. A label the current-pay
  pattern did not know ("cost to company", "CTC currently drawing") fell through to the taught answer. Now the kit's
  field is the only source: the pattern knows more wordings, a yearly figure I type or fix on a form becomes the kit's
  current CTC, and a taught yearly figure that differs from the kit is dropped every time a kit is read or saved. No
  script touched the live database. The 4.5 entries leave it the next time the kit is saved.
- Number boxes (ProArch, "151,500,000"). A box that adds commas reads a value set over an old one as typed after it.
  A number box is now emptied first and then given the plain figure once.
- Expected salary. The rule was the top of the JD range. Now it is the middle, in India never under 10 LPA (10 to 15
  gives 12.5), and the saved 15 LPA only when the JD has no range. Abroad also takes the middle.
- EUR 14k for a US job (n8n). Two causes: a "€" anywhere in the posting set the currency, and a single small figure
  ("€1,000 learning budget") was read as the package and then raised to the 15k floor in euros. The job's country now
  sets the currency, and one figure counts as pay only with a pay word beside it and no perk or funding word.
- LinkedIn ending in "/ia" (Conduct). Not reproduced, so the cause on that page is not proven. What is proven: once
  RADAR filled a box it never looked at it again, so anything the page did to it afterwards stayed. A link the page
  changes after the fill is now put back as saved, once per box, and the panel logs it.
- "Yes" in an open text box and "I accept" in a dropdown (Empirical, Cloudflare). One cause: the consent step tried
  seven consent words on any required question holding a word like "understand" or "confirm", whatever its kind. It
  now runs only on a control with choices and picks only a choice that control offers.
- My name in "Name one resource" (Empirical). The name rule matched any label starting with "Name". It now matches
  "Name", "Full name" and "Name (...)" only. The AI's answer is also checked: a bare Yes or No, or my name, for a
  question that asks for words is thrown out and the question stays under NEEDS YOU.
- "I know someone at the company" (Ibotta). The list had no careers page option, so the AI chose. Now a job board
  option is picked ("Other job board" first), and an answer that claims a referral is thrown out.
- Open source "Yes" with "Which ones?" empty (LiveKit). The AI answered without anything in my materials. Now both
  questions stay under NEEDS YOU unless the resume or portfolio names a contribution. An answer I taught is still used.
- Skills and MCP: `systematic-debugging`, `playwright-chrome-extension-testing`, `humanizer`.
- Tests: three new extension tests, each failing on 1.55.0 with the reported value ("121,500,000", "Yes", ".../ia"),
  and unit tests for pay, current CTC, the name rule, the source question and open source. `npm run check`: 600
  passed. Playwright: 31 passed.
- Still open: SPAN's and Conduct's real pages were not opened, so their exact labels are unconfirmed. Settings should
  show current CTC 3.84; if that box is empty the old taught figure is still used until 3.84 is typed once.
- Commit: `85b1743`

### Phase 4 · bot checks and no-AI notes · 2026-12-21

- Already there from batch 04: a form or JD that says "do not use AI", "avoid AI-generated responses" or "without the
  help of AI" gets my facts and choices only, and its written answers stay under NEEDS YOU. Kept.
- Root cause of what still got drafted: nothing looked for a bot check, so Empirical's tortoise question went to the
  AI like any other question, and the short form "No AI please" was not in the no-AI pattern.
- Fix: a question (or its help text) that speaks of bot-driven or automated applications, or asks me to prove I am
  human, is never sent to the AI. It stays under NEEDS YOU with the note "a bot check: your own answer". "No AI
  please" now counts as a no-AI note. A plain sum or letter count is still worked out by the existing check solver.
- Skills and MCP: `systematic-debugging`. No extension change in this phase: the server decides what is drafted.
- Test: "a bot check and a no-AI note are never drafted". `npm run check`: 601 passed. Playwright: 31 passed.
- Still open: a bot check worded in a way the pattern does not know still reaches the AI. New wordings get added as
  they turn up.
- Commit: `9a0ad52`

### Phase 5 · jobs only a US citizen or cleared person can take · 2026-12-21

- Root cause: no filter read the JD for a citizenship or clearance requirement, so Spear AI sat in the GHOST list.
- Fix: the dashboard already reads the JD of every job abroad to look for a visa or relocation offer. The same read
  now checks for "must be a U.S. citizen", "US citizenship required", "Secret clearance", "Top Secret", "TS/SCI" and
  "security clearance required". Such a job is hidden from Discovery, GHOST and MAYBE and counted in HIDDEN BY FILTERS
  as "US citizens or clearance only". A job I saved myself stays. The equal-opportunity line that lists citizenship
  and "no clearance required" do not count.
- Skills and MCP: `systematic-debugging`. No extension change: the list is built by the server.
- Test: "jobs only a US citizen or a cleared person can take" in `src/lib/discovery/filters.test.ts`.
  `npm run check`: 603 passed. Playwright: 31 passed.
- Still open: only jobs abroad have their JD read, so a remote job that names no country is not checked. ZERO-DAY
  picks its jobs elsewhere and was not changed.
- Commit: `611c826`

### Version · 2026-12-21

- Extension 1.55.0 to 1.56.0. Reload it at `chrome://extensions` once no form is answering.
- Phase 1b, the live check of batch 06 in the owner's Chrome, is not done: remote debugging was never switched on
  during this run, so SmartRecruiters (CERN), Horizon Industries, Palantir London and Spear Data were not opened.

### Still open after batch 07 · noted 2026-12-21

- The live check (phase 1b) is the only part of batch 07 not done. The owner does it later from his own setup:
  HACK one SmartRecruiters job, then Horizon Industries, Palantir London and Spear Data, and read the red line on the
  card.
- No tool attaches to a running Chrome on this machine. Tests run in Playwright's own Chromium, on saved pages and
  fixtures only.
- Batch 08 work is logged in `docs/radar-upgrade-log.md`. Phases that change the extension add a pointer here.
- Batch 08 phase 1: new icons from `public/brand/radar-mark.svg`, extension 1.56.1. See `docs/radar-upgrade-log.md`.

- 2026-12-21 · 1.57.0 · the popup shows your plan and the form fills left today (batch 08 phase 8, see docs/radar-upgrade-log.md).
- 2026-12-21 · 1.58.0 · NEEDS YOU offers a remembered answer for one tap (batch 08 phase 9, see docs/radar-upgrade-log.md).
- 2026-12-21 · 1.59.0 · the panel is a bottom sheet under 480 px, a Firefox build (batch 08 phase 12, see docs/radar-upgrade-log.md and docs/mobile-install.md).
- 2026-12-21 · 1.60.0 · taught answers carry the field's kind and choices for the answer bank; end of batch 08 (see docs/radar-upgrade-log.md phase 13).
- 2026-12-23 · 1.60.1 · a form tab you close reaches RADAR: filled is logged as applied, never opened is dismissed (see docs/radar-upgrade-log.md).
- 2026-12-23 · 1.61.0 · a form on Jobs by Workable starts clean, like one on apply.workable.com: its saved draft of an earlier try is removed before the page reads it (batch 14 phase 4, see docs/radar-upgrade-log.md).
