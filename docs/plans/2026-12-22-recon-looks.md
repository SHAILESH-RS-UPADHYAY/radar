# Batch 11: two looks for the Recon inbox

## What was asked

1. `/recon` gets a new layout: header with the last run and three counters, a list about 380 px wide, and the selected
   job in detail beside it. Under 768 px the detail is a full-width sheet with a back button and actions at the bottom.
2. Night Ops, the default look.
3. Classified Dossier, chosen in Preferences or with a small toggle on `/recon`.
4. The choice is saved per user (migration 047), in this browser until 047 is applied.
5. One component tree. A look changes only tokens, fonts, wording and the decorative pieces.
6. Every animation stops with reduced motion. Text passes 4.5:1, buttons are real, focus is visible, axe is clean.
7. Recon's data, filters, worker and API stay as they are. Y, N, L, J, K and every action keep working.
8. Screenshots of both looks at 360, 768 and 1366 px in `docs/screenshots/recon/`.

## What the code said before starting

- The inbox API does not send the skills you have, the posted date, the JD, the job's id, the last run or how many jobs
  are tailored. The API stays untouched, so these come from beside it: `GET /api/match/:id` (new, read only, one query,
  your own match only) for the selected job, and the page's server part for the last run and the tailored count.
- There is no run number, so the header shows the time alone.
- Fonts: the brief names `next/font/google`. That loader downloads from Google during the build and stops the build when
  the download fails, which broke CI and deploys before (`5df1338`), so every typeface comes from npm (`src/app/fonts.css`).
  The new ones do too: same typefaces, also served from our own domain.
- The site-wide looks (CONFIG://LOOK) restyle every `button`, `h1` and `input`. `/recon` has looks of its own, so the
  site look comes off while you are on it.
- Colours of the brief under 4.5:1: `#7A6A4E` on the file (4.39) and on a tab (3.27), `#B3261E` on a tab (4.07).

## Phases

1. **Layout and Night Ops.** Tokens, fonts, the shared tree, the detail route, the header reads. Skills: frontend-design
   (anthropics/skills), Context7. Check: unit tests, Playwright at 360, 768 and 1366 px.
2. **Classified Dossier and the choice.** The look, Preferences, the toggle, migration 047 with its rollback, tested on a
   Docker Postgres. Check: before and after 047, screenshots of both looks.
3. **Motion, accessibility, polish.** Stamp, tabs, reduced motion, empty states, `@axe-core/playwright` on both looks,
   final screenshots. Then `/code-review`.

After each phase: `npm run check`, the build and the extension's Playwright tests, a signed commit, a push, and the deploy
watched to the end.
