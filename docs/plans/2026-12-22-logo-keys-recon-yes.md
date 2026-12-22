# Batch 12: the dial everywhere, your own AI keys, a fast Recon Yes

## What was asked

1. Static icons from the portfolio's dial: SVG favicon, PNG 16/32/48, Apple 180, manifest 192 and 512 (any) and 512
   (maskable). Manifest name RADAR with matching colours. Old logo files out.
2. The dial turns in the browser tab: about 8 to 10 frames a second, only while the page is visible, never with reduced
   motion, low CPU, cleaned up on navigation.
3. The moving dial in the dashboard header, sign-in, loading screen, onboarding, the install prompt and Night Ops. The
   wordmark stays text.
4. Settings, AI keys: ten providers and any OpenAI-compatible server, in the user's own order, with a model, a switch, a
   pin per task, last use and last error per key. Migration 048. Every AI call tries the user's keys first, then RADAR's
   free Gemini. Keys sealed, custom addresses checked against the server's own network.
5. The same component as a step in onboarding, with a Skip that keeps today's behaviour.
6. Recon's Yes answers at once and the work runs in the background: measured first, then fixed, with Tailoring, Ready to
   apply and an error state in both looks.

## What the code and the live site said before starting

- The portfolio's dial and RADAR's mark have the same geometry (`src/visuals.tsx` there, `RadarLogo.tsx` here). The
  motion differs: 3.2 s a turn there, 3.6 s here.
- No page on the live site links a favicon. `metadata.icons` in the root layout names the Apple icon only, and Next adds
  the file-based `icon.svg` only when `metadata.icons` is not set. `/favicon.ico` is a 404 too, so the tab shows the
  browser's blank icon.
- With `byo_keys` on, an account without a key has no AI at all, and the admin's own saved keys are never used. Both
  change: own keys first for everyone, then the shared free Gemini.
- Every AI call goes through `completeJson` in `src/lib/ai/tailor.ts` (plain fetch, plus Anthropic's SDK), so the order
  and the fallback are changed in one place.
- `src/lib/apply/sources.ts` already keeps private addresses out, but looks the name up twice (once to check it, once
  to connect). Custom servers need the checked address to be the one connected to. Both will use one guard.
- `user_ai_keys.user_id` points to `user_profiles`, so a key can be saved once the profile exists.
- Yes awaits the whole tailoring inside the request (`src/app/api/scout/inbox/route.ts`), with the plan and the cover
  letter in one AI reply. The letter gets no humanizer pass today; form letters do.

## Tools

| Tool                                                                                           | Used for                                                                                                |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Playwright (own Chromium only)                                                                 | the portfolio's live dial, icons, favicon frames, screenshots, the settings, onboarding and Recon flows |
| Context7 and the docs in `node_modules/next/dist/docs`                                         | Next 16 icons and manifest, `Reorder` of framer-motion                                                  |
| sharp (comes with Next)                                                                        | the PNGs, so `@resvg/resvg-js` is not needed                                                            |
| framer-motion `Reorder` (already installed)                                                    | drag to reorder, with up and down buttons; `@dnd-kit` is not needed                                     |
| plain fetch and `@anthropic-ai/sdk` (the repo's style)                                         | the providers; the Vercel AI SDK is not in the repo, so its packages stay out                           |
| OWASP SSRF cheat sheet, each provider's own docs, one call with a fake key per provider        | custom addresses, model lists, error statuses, key pages                                                |
| Docker Postgres and PostgREST, `supabase-postgres-best-practices`                              | migrations 048 and 049, RLS                                                                             |
| frontend-design, webapp-testing, systematic-debugging, humanizer, security-review, code-review | screens, tests, the slow Yes, copy, reviews                                                             |

Searched with `npx skills find` for SSRF, favicon, queue, API key and reorder skills. Nothing was installed: the SSRF ones
are attack guides or notes for another library, the favicon ones wrap ImageMagick, and the queue ones are for services
RADAR does not use.

## Phases

1. **Static icons.** `public/brand/radar-dial.svg`, `scripts/make-icons.mjs`, the file convention for the page head, the
   manifest. New: page tests that run on a production build with invented settings (`e2e/site`, `npm run test:site`,
   also in CI). Check: each icon address in the head and the manifest answers 200 with the right type and pixel size.
2. **Moving favicon.** The dial's still parts are drawn once and one turn is kept as 32 pictures, so nothing is drawn
   after the first turn. Check: unit test of the timer, and the icon link changing on a visible page.
3. **Moving logo.** `RadarDial`, used by `RadarLogo`, the install prompt and Night Ops. Check: screenshots at 360 and
   1366 px, reduced motion, both Recon looks.
4. **AI keys.** Provider table, guard for custom addresses, router, migration 048, API, Settings. Check: order and
   fallback, switched-off keys, the custom call, each blocked address, no key in any reply or log, RLS on Docker, the
   old table shape. Then `/security-review`.
5. **Onboarding step.** Check: a mocked key and Skip, on a phone width too.
6. **Recon Yes.** Timing first, then the cause, then the job on the worker with migration 049. Check: Yes returns fast,
   Tailoring turns into Ready to apply, a failed call retries and then shows its error, both looks. Then `/code-review`.

After each phase: `npm run check`, the build, both Playwright suites, a log entry, a signed commit, a push, and the deploy
watched to the end. Migrations are applied by the owner; until then the code works on the old tables.
