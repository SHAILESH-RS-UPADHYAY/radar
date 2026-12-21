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
- Commit: written in by the next commit.
