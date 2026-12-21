# Extension fix log

One entry per phase: what was checked or fixed, the root cause, the skills and MCP servers used, the test, what is still
open, and the commit. A commit cannot hold its own hash, so each entry's hash is written in by the commit after it.

## Batch 07 (extension 1.55.0)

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
- Commit: written in by the next commit.
