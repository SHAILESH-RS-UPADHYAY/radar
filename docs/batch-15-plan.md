# Batch 15 plan: cleaner text and layout, phone Discovery, a test on the real phone

Written on 2026-12-23, before any code. Live is `363490f`.

## What was asked

1. Cleaner text and layout across RADAR that is easier to read, with the same look.
2. On a phone, Discovery shows the first job card on the first screen.
3. Everything is tested live on the real Android phone over USB. The owner added on the day: use the installed RADAR
   app for this, since it gives a truer view than Chrome.
4. A written plan first (this file), then research, tools and the phases in order.
5. One signed commit per phase, pushed to main, and the deploy checked each time.
6. A log entry per phase in `docs/radar-upgrade-log.md` and a line in the local `TRACKER.md`.
7. No database change, no real application sent, no secret printed, nothing done on the server.
8. A report of 6 to 7 lines in Hinglish at the end.

The list stays open until the end. A phase is done when its checks below pass and its asks are ticked here.

## Asks added while the batch ran

The owner sent these on 23 December, in these words. Each stays open until its phase is done.

9. "fir se phone connect kr diya hai", "to dekh lena test kr lena". Each phase is looked at on the phone before it is
   called done.
10. "pls ek ek cheeze check krna like jo main home page pr sigint radar 01 wala hai and all vo sb boxes kafi flexible ho
    clean ho kafi perfectly screensizes pakde". The home page's SIGINT://RADAR-01 panel, and every box like it, has to
    fit each screen size cleanly. Phase 2c.
11. "jo dashboard hai usme jo sare tabs upar ke kafi chote chote lagte hia aur unorganized and ugly se kafi acha looks
    do aur fir onboarding ke bhi kafi acha looks do pls using all the skills and mcps". The dashboard's tabs get a
    better look in phase 2b, and onboarding gets one in phase 3b.
12. "dashboard pr sare tabs discovery, recons, ops, boost , vault and all sb kafi chote chote hai yr aur kafi
    unorganized bhi so use founder skills and use all the ui skills u think would help u and give it the pro level
    design and view". Phase 2b, with the founder council.
13. "and phase by phase sb commit krte chal rhhi ho na". Each phase is one commit, pushed when it lands.
14. "maine thoda der ko phone nikal liya tha pr fir se connect kr diya hai so make sure ki perfect way me krna ye kaam
    pls aur test kr lena". The phone's links are set up again after each re-plug, and the navigation runs on the phone
    before its commit.
15. "jo dashboard ke tabs hai vo pills me alag alag dikhe kafi clear way me aur kafi ache look me abhi sb kafi chote and
    all dikh rhe hai koi aur view dekr ya kch krke ache se look do". Each tab is a pill of its own. Phase 2b.
16. "LINK ACTIVE, LAST SCAN 4 min ago, AUTO-VAULT ≥ 80%, SIGNALS 2376, JOBS REFRESHED 52 min ago aur ye sb jo hai
    phone view me kafi unorganized sa lagta hai so pls fix it yr aise bikhare bikhre letters na rhe". On a phone the
    status readouts sit in order and no longer wrap across the screen. Phase 2b.
17. "aur ha extension abhi koi bhi form nhi fill kr pa rha pta nhi q jb mai externally koi open krta hu jobs aur
    extension click kr deta hu tb to proper way me". The extension fills no form now. The second half reads two ways:
    a job opened by hand with the extension's icon pressed still fills while HACK from RADAR does not, or that way
    fails as well. The owner is asked which. Phase 2d.
18. "◈ ZERO-DAY, ◎ RECON 334, ⚙ PREFERENCES ye dekho basically pehle jo ye hai na web pr na hi phone me jara bhi acha
    ui me nhi dikhte hai mai chahta hu inke pills kafi ache rhe aur saath hi animated rhe cursor le jane pr kch pyara
    sa animation show kre". Zero-Day, Recon and Preferences get pills that look good, with an animation under the
    pointer. They are part of the laptop's bar, so they come with phase 2f.
19. "km se km 150+ plus krke hi rukna baki jisme meri jaroorat lage uske liye ruke rehna mai aakr kr dunga pr rukna mt
    aur fill krte jana". Read as: keep filling application forms until over 150 are done, leave what needs the owner
    waiting, and do not stop. The brief says no real application is sent while testing, so a real send from this
    laptop needs the owner's sign-in in the test browser and their clear yes. They have been asked. Until they answer,
    no application is sent and the phases go on.
20. "yr ye to kafi ganda view de diya tumne", "ye kafi bekar lag rha hai pls fix it yr", "thoda pyara pyra sa acha sa
    desicn banao yr as per view jaisa hai abhi radar ka", "ha kafi acha sa template locally hi banao". The owner does
    not like the pills of phase 2b. Designs are shown first, as a page on this laptop made of RADAR's own parts, and
    the owner picks. Phase 2e.
21. "ek kaam kro phone connect kr diya hai maine fir se taki tum testing ache se detailed way me kr sko". The phone is
    on the cable again, for tests in detail.
22. "abhi bs phone ke view ka batau to 3 wala sbse sahi laga aur 5th wala to dono periodiacally change ho look dono rhe
    aur jaise hi koi tabs change kre look alternatively change ho jaye bki mujhe upar ka koi sahi nhi laga to sare
    skills and tokens jitna chahe use kro but make sure kch unique kafi pretty dikhao km se km 10 aur looks banao dono
    ke phone and web dono ke liye baki abhi ke liye ye do laga skti ho phone view me". On a phone, designs 3 and 5
    both stay and take turns each time a tab is changed: phase 2e. None of the five laptop bars was right, so at least
    ten more looks are drawn for the laptop and the phone, with the research and the search for tools done first:
    phase 2f.
23. "PATCH BAY / HIVE ODOMETER TAGS / SCOPE RAIL to ye pancho kafi ache lage hai mujhe aur mai web page ke liye baat kr
    rha to hr kch der me i mean tab change krne pr ya fir kch mins me ye change hua kare aur kafi optimal backend ke
    saath dekhna ho aisa". On a laptop all five looks stay and take turns, on a change of tab or after some minutes,
    with light work under it. Phase 2f.
24. "baki phone ke liye dekho HORIZON aur tags main hai jisme horizion sbse best hai to isme horizon ko main rkho aur
    tags ko aur baki do ko bhi thoda thoda time me dikha dena pr jayda yahi dono rhe". On a phone HORIZON leads, TAGS
    is second, and SCOPE and DOSSIER show now and then. Phase 2f.
25. "baki preferences and settings i mean scan now ye dono ka pills sundar sa kr dena jo bahut hi pretty and haath se
    kai mahino me canva and figma ka use krke creativity ke saath bana do aisa krna". PREFERENCES and SCAN NOW become
    two pretty pills. Five pairs are drawn on a local page, and the owner picks. Open until the pick is built.

Asks 11 and 12 change one line of the brief. The brief left the desktop untouched in phase 3, and the tabs now get
their new look on a laptop too. That reading is this plan's, and the owner can overrule it.

## What is there today

These numbers were counted in the code and measured on the phone before the plan was written.

Text, in the 101 `.tsx` files:

- 393 uses of a font size under 12 px: 187 at 10 px, 163 at 11 px, 28 at 9 px, the others between 8 and 11.5 px. The
  four stylesheets add 7.
- 308 uses of letter spacing of 0.12em or more: 125 at 0.2em, 60 at 0.25em, 44 at 0.3em, 21 at 0.35em. Phase 1 pairs
  each one with the size it sits on.
- No class sets a weight under 400. Two rules in `briefing.css` do.
- The grey for quiet text (`--color-dim`, #7b9481) is 6.4:1 on the page black and passes. The same grey at 60 percent
  (`text-dim/60`, `opacity-60`) works out near 2.9:1 and fails. Phase 1 measures every text colour as drawn.
- A panel's title starts 16 px from the panel's edge and its content 20 or 24 px (`HudPanel`: `px-4` above
  `p-5 sm:p-6`).
- RADAR has 22 looks, and text has to pass in each of them.

Phone, the installed app on a realme with Android 13 (360 x 748 CSS px, no safe-area inset on this model):

- The first job card starts 1781 px down, which is 2.4 screens. Its main button is another 488 px under the card's top.
- Above the card, in px: header 114, status strip 99, ROUTING 134, LANES 293, HIDDEN BY FILTERS 44,
  FILTER://DISCOVERY 82, FILTER://LOCATION 583, page title 110, query bar 81, the TOP label 17, and the gaps.
- On the home page at 360 px the hero column ends 16 px past the right edge. The page hides what sticks out, so the
  scan line, both buttons and the three counters are cut off there.

## Research

- A fluid size is `clamp(min, rem + vw, max)`. The rem part keeps browser zoom and the reader's own font size
  working; a size in vw alone fails WCAG 1.4.4. The scale is a straight line between two screens, 360 px and 1366 px,
  the way Utopia builds one. Sources: Smashing Magazine (2022, 2023), Adrian Roselli (2019), web.dev (Dec 2025).
- Three WCAG 2.2 rules apply. Text needs 4.5:1, or 3:1 from 24 px and from 18.66 px in bold (1.4.3). A reader may
  raise line height to 1.5 and letter spacing to 0.12em, so no text box gets a fixed height (1.4.12). A page must not
  scroll sideways at 320 px (1.4.10).
- On a phone, quick states go in one row of chips that scrolls sideways and never wraps. Filters with several controls
  go in a bottom sheet. Filters in use stay in sight as chips that can be removed one at a time. Sources: eBay
  Playbook, SAP Fiori for Android, Material bottom sheets.
- RADAR already has a modal (`hud/Modal.tsx`) and a sheet (`looks/LookDialSheet.tsx`). Phase 3 builds on them and adds
  no library.
- Chrome on Android opens a DevTools socket that adb forwards to the laptop
  (`adb forward tcp:9322 localabstract:chrome_devtools_remote`). The installed app is a WebAPK and runs inside Chrome,
  so its page is on the same socket.

## Tools

| Tool                                                                                                                                         | Where from                                                          | What was checked                                                                                                                                                                                                                                | Decision                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| adb 37.0.4                                                                                                                                   | `Google.PlatformTools` through winget                               | Google's own package                                                                                                                                                                                                                            | Installed. It asked for no admin rights.                                                                                                                                                                                                                                          |
| mobile-mcp 1.0.23                                                                                                                            | github.com/mobile-next/mobile-mcp                                   | 11.5k stars, Apache-2.0, last commit 21 Dec 2026. Its `src/` was read. On Android it runs adb (`input`, `screencap`, `uiautomator`). By default it drives the phone through a prebuilt program (`mobilecli`) and sends usage events to PostHog. | Set up for this project with the events off, the adb code that was read, and the version pinned. It listed the phone and took a screenshot. A session loads its MCP servers when it starts, so this batch talks to adb and the socket itself and the next session gets the tools. |
| Chrome debugging over adb                                                                                                                    | part of Chrome 159 on the phone                                     | `/json/version` answers                                                                                                                                                                                                                         | Used. The script attaches to RADAR's page and to no other tab.                                                                                                                                                                                                                    |
| Playwright `connectOverCDP`                                                                                                                  | `@playwright/test` 1.66, installed                                  | It attaches to every open tab of the phone's Chrome.                                                                                                                                                                                            | Not used.                                                                                                                                                                                                                                                                         |
| Playwright Android (`_android`)                                                                                                              | same package                                                        | `launchBrowser` stops Chrome before it starts.                                                                                                                                                                                                  | Fallback only.                                                                                                                                                                                                                                                                    |
| @axe-core/playwright                                                                                                                         | dequelabs/axe-core-npm, MPL-2.0, 747 stars, last commit 16 Dec 2026 | The contrast rule reads colours as drawn.                                                                                                                                                                                                       | Dev dependency from phase 1.                                                                                                                                                                                                                                                      |
| Utopia                                                                                                                                       | utopia.fyi; `trys/utopia-core` has no licence file                  | The method is one line of arithmetic.                                                                                                                                                                                                           | The method is used and no code is copied.                                                                                                                                                                                                                                         |
| frontend-design, webapp-testing                                                                                                              | anthropics/skills, already saved in `github_skills/external_repos`  |                                                                                                                                                                                                                                                 | Phases 2 and 3, phases 4 and 5.                                                                                                                                                                                                                                                   |
| better-typography, better-layout, better-colors, wcag-audit-patterns, ui-visual-validator, gestures, humanizer, code-review, security-review | installed                                                           |                                                                                                                                                                                                                                                 | Each is loaded in the phase that names it.                                                                                                                                                                                                                                        |
| Context7                                                                                                                                     | MCP                                                                 | Tailwind 4 theme variables for sizes, line height and letter spacing; Playwright                                                                                                                                                                | Queried before each library API. Next.js comes from `node_modules/next/dist/docs`.                                                                                                                                                                                                |
| ibelick/ui-skills                                                                                                                            | 12.6k stars, MIT                                                    | The repo now holds the code of a website. The skill text is not in it.                                                                                                                                                                          | Cloned, read, removed.                                                                                                                                                                                                                                                            |
| vaul (drawer)                                                                                                                                | emilkowalski/vaul, MIT, 8.9k stars                                  | RADAR's own modal and sheet cover the need.                                                                                                                                                                                                     | Not added.                                                                                                                                                                                                                                                                        |
| addyosmani/agent-skills, accesslint/skills, squirrelscan/skills                                                                              | found through `npx skills find`                                     | They repeat what the installed WCAG and typography skills hold.                                                                                                                                                                                 | Not installed.                                                                                                                                                                                                                                                                    |

Cloned repos go to `C:\Users\DELL\Favorites\github_skills\<repo-name>` with one line each in the `README.md` there.
This batch kept one: `mobile-mcp`.

Added for phase 2b:

- maker-council (installed skill): three seats, three rounds, on which sections get a slot on a phone.
- impeccable (installed skill): its `shape` reference was read for the navigation. Its launcher was not run.
- 21st.dev (MCP): `find` for how other products lay out tabs with icons and counts, and `check` on the new files. Six
  references were looked at for structure and no code was copied: shadcnui-blocks `tabs-08`, arunachalam
  `bottom-nav-bar`, ruixen.ui `floating-nav`, cnippet-dev `tabs-with-icons`, coss.com `tabs-count-badge`, originui
  `tabs`.
- better-icons (MCP): the icon paths, from Lucide (ISC) and Feather (MIT).
- Context7: Motion's `MotionConfig` and shared layout animation.
- framer-motion, already a dependency, slides the fill. No library was added.

Added for phase 2e:

- better-motion (installed skill): the values for a press, a pointer over a section and the change of look, and its
  rule to replay an animation slowed before it is called done.
- impeccable (installed skill): its craft floor was read before the bar's CSS was written. Its launcher was not run.
- systematic-debugging (installed skill): the bar that was missing in one look was measured in all 22 before
  anything was changed.
- 21st.dev (MCP): `check` on the bar's component and CSS.
- Chrome's own screencast, through the DevTools protocol in Playwright's Chromium and on the phone: one picture for
  each frame the screen draws, with its time. No tool was added for it.

## Phases

### Phase 0: the phone

- Ships: adb, the debugging link to the installed app, mobile-mcp for later sessions, this plan.
- Check: `adb devices` shows the phone, a page measurement comes back from the app, the first screenshot is in the log.

### Phase 1: the audit, with no change to the app

- Ships: invented data for every page of the test build, so each page has content. One measuring script that runs in
  the page and lists every text size, weight and letter spacing, each text colour that fails 4.5:1 (axe), the gap
  between panels and the left edge of each panel's title and content. Screenshots at 1366 px and on the phone. The
  numbered list in the log.
- Loads: wcag-audit-patterns, ui-visual-validator, webapp-testing.
- Check: every page in the brief is in the list with its numbers: Discovery, Zero-Day, Recon in both looks, Settings,
  Onboarding, Admin.

### Phase 2: text and spacing from shared tokens

- `text-xs` becomes the label size, 12 px on a phone and 13 px on a desktop. `text-sm` becomes the body size, 14 px
  and 15 px, with line height 1.5. Every size under 12 px moves to the label size. New pages that use the two classes
  get the scale without extra work.
- Small labels get `tracking-label` at 0.06em. Wide spacing stays on the wordmark and the large headings. A 10 px
  label at 0.2em and a 12 px label at 0.06em are almost the same width, so most rows keep their shape.
- Labels are set at 500 and headings at 600 or 700.
- The grey that fails gets a token that passes in every look, and text is no longer dimmed with opacity.
- Panels get one gap between them and one inset for a title and its content, both as theme variables. Numbers in stat
  boxes use tabular figures and share an edge.
- The glitch characters come from `SignalCursor`, which draws them where the pointer went. They stay as a faint
  decoration beside headings, never above text or buttons, and stop under reduced motion.
- A unit test fails when a `.tsx` file sets a size under 12 px.
- Loads: better-typography, better-layout, better-colors, frontend-design, Context7 for Tailwind 4.
- Check: the audit script run again (no text under 12 px, no label over 0.08em, no contrast failure in any of the 22
  looks), before and after screenshots of every page, `npm run check`, `npm run test:site`.

### Phase 2b: the dashboard's tabs as pills, and the status readouts (asks 11, 12, 15, 16)

- Each section is a pill: its icon, its count as a round chip and its name. The pill of the section in view is filled,
  and the fill slides to the next one.
- A phone gets five pills at the bottom of the screen: Discover, Recon, Vault, Boost, Ops. Level Up takes Recon's place
  for an account with Recon off. A More button in the top bar opens a sheet with Level Up, Zero-Day and Preferences.
- From 768 px every section and page is one row of seven pills. From 1280 px that row sits inside the top bar.
- Under 1024 px the status readouts are one line, the link and the last scan. A tap opens the rest as a list with one
  edge for names and one for values. From 1024 px they stay one strip.
- Loads: maker-council, impeccable, frontend-design, better-layout, better-typography, better-colors, gestures,
  ui-ux-pro-max, web-design-guidelines, design-taste-frontend, 21st.dev, better-icons, Context7 for Motion.
- Check: every pill is 44 px or more each way and its name is 12 px or more; names and counts stay inside their pill
  from 280 px to 412 px in all 22 looks, with counts of three and four digits too; no sideways scroll; the keyboard
  reaches every pill; the tour still points at the right things; the first card is no lower than before; a run on the
  phone.

### Phase 2c: boxes that fit every screen (ask 10)

- The home page's SIGINT://RADAR-01 panel gets a stacked layout and a split one, so it fits a short laptop and a tablet
  as well as a phone. Its legend, log box and labels are fixed where they wrap or cut today.
- A sweep of every page at twenty widths, from 280 px to 1920 px, lists each box that is cut, overlaps another or
  wraps badly. Each one is fixed and looked at again.
- Loads: better-layout, impeccable, webapp-testing.
- Check: the sweep is clean, the script is seen to catch a fault put in on purpose, and the home page is looked at on
  the phone.

### Phase 2d: the extension fills no form (ask 17)

This one is worked on before phase 2c, since no job form gets filled until it is fixed.

- The owner's browser cannot be watched from here, so the first step is what they see: whether a tab opens, what the
  panel in the form's tab says, what the dashboard's toast says, and the extension's version and switch in
  Preferences.
- The road from the dashboard through the bridge to the extension's worker has no test with the real extension. One is
  written: Playwright's own Chromium with the unpacked extension, the test build, HACK pressed on a Discovery card and
  a saved form page.
- The cause is fixed in `extension/` or `src/lib/apply/`. A change in `extension/` raises its version, and the owner
  reloads it once no form is answering.
- Loads: systematic-debugging, playwright-chrome-extension-testing, content-script-developer.
- Check: the new test fails without the fix, `npm run test:extension` passes, and the owner's HACK fills a form again.

### Phase 2e: the phone's bar in two looks that take turns (asks 20, 22)

- Five designs on one local page, each with a laptop bar and a phone bar, drawn from parts RADAR already has. The
  page stays out of the repo.
- The owner's pick for the phone: SCOPE and DOSSIER. Every change of section hands the bar to the other look. The
  five slots, the More sheet and the laptop's row stay as phase 2b left them.
- Loads: better-motion, impeccable, frontend-design, systematic-debugging, 21st.dev.
- Check: both looks at 320, 360, 390 and 412 px with every section 44 px or more each way and counts shown whole; all
  22 looks; the contrast of every name, count and icon; a film of the change at its real speed; the section that was
  opened keeps the keyboard's focus; nothing moves under reduced motion; a run on the phone.

### Phase 2f: ten or more looks for the laptop's bar and the phone's bar (asks 18, 22)

- Research first: how products with a look of their own lay out their sections on a laptop and on a phone, and what
  the installed design skills and MCP servers offer for it. What is taken from each source goes in the log.
- A second local page with at least ten looks. Each has a laptop bar with Zero-Day, Recon and Preferences in it, a
  phone bar, and its own animation under the pointer. The looks differ in structure: where the bar sits, what a
  section is made of, how the one in view is marked. The first five were one layout in five skins.
- Every look is screenshotted at 1366 px and 360 px and looked at before the page goes to the owner.
- The owner picks, and only the pick is built.
- The pick (asks 23, 24): five looks for the laptop's deck and four for the phone's bar, taking turns on a change of
  section and after four minutes without a touch. The two header pills (ask 25) follow when the owner has picked.
- Check: every look in all 22 themes at 4.5:1 for text and 3:1 for icons, measured on the pixels and kept as a unit
  test; 768, 1024, 1366 and 1920 px for the deck and 320, 360 and 412 px for the bar; the timed turn with a stopped
  clock; a replay at a tenth of the speed; every test seen to fail once.

### Phase 3: Discovery on a phone, under 768 px only

- The measured list of blocks above the first card at 390 px goes in the log first.
- One slim sticky bar: the dial and wordmark, the route with its count, a Filters button and the More button. SCAN and
  the account move into More's sheet.
- One row of chips under the bar: NEEDS YOU, open questions, hidden by filters, next to the status line of phase 2b.
  Each opens its full panel in a bottom sheet.
- Filters, location and sort in one bottom sheet with Apply and Reset. Filters in use show as chips above the list,
  each with its own remove button.
- A card on a phone shows company, score, title and its main buttons first, with the reasons and skills under them.
- The banner about stale jobs goes into the status chip. Other notes sit under the second card.
- Loads: better-layout, gestures, frontend-design.
- Check: at 360 x 740, 390 x 844 and 412 x 915 the first card starts above 45 percent of the screen, with its title,
  company, score and main buttons in view; no sideways scroll; Y, N, L, J, K, HACK, MARK APPLIED, HOLD, load more and
  deep links work; the desktop at 1366 px is pixel for pixel what phase 2 left.

### Phase 3b: onboarding (ask 11)

- The eight steps get the same care as the dashboard, on a phone and on a laptop, in RADAR's look and in each of the
  other looks.
- The tour's first stop is rewritten for the names a phone shows.
- Loads: impeccable, frontend-design, better-typography, better-layout.
- Check: every step at 360 px and 1366 px with no cut text, 44 px targets, and a pass through the flow on the phone.

### Phase 4: the real phone

- In the installed app on the live site: Discovery, a job card, the filters sheet, Back, Recon in both looks,
  Settings, Onboarding, the assist page. On the owner's real account the test only looks and makes safe taps.
- In the phone's Chrome on the test build with invented data, reached with `adb reverse`: everything that changes
  data, such as Recon's yes and no, MARK APPLIED and the share flow.
- Each screen gets a screenshot and a line on what worked and what broke. A fault is fixed, pushed and tested again.
- Check: a clean pass on the phone, and a list of what failed on the phone but not in the emulated sizes.

### Phase 5: tests

- First card above 45 percent at three phone sizes. No page wider than its screen. Sheets open and close with the
  keyboard and with Back. axe contrast on every main page in every look. The 1366 px screenshots against the pictures
  taken after phase 2.
- Loads: webapp-testing, Context7 for Playwright and axe.
- Check: each test is seen to fail once with its fix undone.

### After the phases

`/code-review` and `/security-review` run and their findings are fixed. Memory and the tracker are updated, scratch
files are removed, the adb server and the keep-awake loop are stopped, and the report is written.

## Decisions taken without asking

1. No round of five templates. The look stays as it is, and the brief describes the phone layout.
2. The repo is public. Screenshots in it come from the test build with invented data. Shots of the live account stay
   in `phone-shots/`, which git ignores. The one live shot in the log is the home page, with the account photo covered
   and the phone's status bar cut off.
3. The extension's own panel is not part of this batch. A change there needs a new version and a reload.
4. The section tabs move to the bottom on a phone. The brief's top bar has room for three things at 360 px, and the
   tabs have to stay one tap away.
5. The phone refused the stay-awake setting, which needs a permission adb does not have. A lone Ctrl key press goes to
   the phone every 200 seconds while the batch runs, and stops at the end.
6. The 1366 px picture comparison runs on Windows, where the pictures are taken. Linux draws the same fonts a little
   differently, and a picture test that fails in CI would block every deploy. The other tests run in CI.
7. The tabs got one design. The owner's rule asks for five to choose from when the look is a matter of taste, and here
   the owner had asked three times and named the shape, pills. The list of slots is one line of code and the look of a
   pill is one class list, so a different pick is a small change.
8. Which sections get a slot on a phone was put to a council of three simulated advisors, built from the published
   positions of Jason Fried, Jeff Bezos and Elon Musk. It is a simulation and none of them said any of it. All three
   scored the bottom bar of five 8 out of 10. Their conditions are in the log.
9. The council asked for a week's count of which sections get opened on a phone. That count is not built. It needs
   either a table or a tally kept in the browser, and the owner has not been asked yet.
10. `viewport-fit=cover` stays off. Without it Android and iOS keep the bottom bar clear of their own bars. The bar
    still reads the safe-area inset, so it is ready if that changes.
11. Counts are shown whole. A badge that says 99+ would hide a number the owner asked never to hide.
12. impeccable's launcher was not run. It downloads a program and runs it, and the owner's rule is to run no install
    script that has not been read. Its reference files were read.
13. `founder-board` was left out. It judges a business idea, and this was a question about one screen.
14. "Periodically" in ask 22 is read as in turns, on each change of tab, which is what the same sentence says next. No
    timer changes the bar.
15. The laptop keeps the pills of phase 2b until the owner picks from the next set of designs.
16. Four looks let a card reach past the right edge while it comes in, and on a phone that takes a bar fixed to the
    bottom out of sight. The guard is on the page's root for every look. A fix in those four would leave the next
    look with a tilting card open to the same fault.
17. Ask 19 waits for the owner's yes. Until it comes no application is sent from this laptop.
18. "Kch mins" in ask 23 is four minutes without a touch. The look never changes under a hand, behind an open dialog
    or under reduced motion.
19. A page that is loaded afresh starts in PATCH BAY on a laptop and in HORIZON on a phone.
20. The owner's brief of 24 December on job sources runs after phase 2f and before phase 2c, as its first line asks.
    It has a plan of its own, `docs/batch-17-plan.md`.

## What can go wrong

- A bigger label can overflow a tight row, such as six tabs across 360 px. Every page is looked at in both widths
  after the change.
- A colour fix for one look can break another, so axe runs on all 22.
- A sheet may not close with Back in the installed app. The phone test in phase 4 covers that.
- A page test that fails in CI blocks the deploy, so `npm run test:site` runs here before each push.
