<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Applying to jobs through RADAR

These rules hold for every session and every Claude account that applies to jobs for the owner.

- RADAR's extension fills the forms. Start each application with ↯ HACK on a Discovery, Vault or Recon card and let the
  extension fill it. Never type into the employer's form yourself (Claude in Chrome or any other tool).
- When the extension cannot answer a question, it lists it under NEEDS YOU in its panel. Answer there: the box fills
  the form field and RADAR learns the answer for every later form.
- When the extension fills something wrong, press HOLD on the fuse before it sends, fix the answer through NEEDS YOU,
  and fix the cause in the code (`extension/`, `src/lib/apply/`) so the next form is right. Consents and any other
  checkbox behaviour are changed in the extension's code, never by ticking them by hand.
- Before a form sends, read every answer: facts must match the owner's materials, and written answers are plain facts
  in 2 to 4 short sentences, with no jokes or metaphors (owner, 2026-12-19). A wrong answer is held, never sent.
- HACK's fuse sends by itself 60 s after pre-flight passes, for a single tab only (the owner's choice, 2026-12-09):
  read the form while it burns and press HOLD on anything wrong. With more than one RADAR tab open (a batch), or when
  RADAR set a declaration (work authorisation, sponsorship, 18+, self-ID, citizenship, a consent box), the fuse holds
  for SEND NOW (2026-12-19). A job is logged as applied only on the employer's success page, or when you close its
  filled tab. Switching on REVIEW BEFORE SEND in the extension popup holds every fuse for
  SEND NOW instead. The panel's ▼ SUBMIT never sends by itself: when the checks pass it opens the same fuse card,
  which burns through tab switches until you HOLD it or press SEND NOW; otherwise it jumps to the first empty
  required question.
- Every sent form's answers are kept on its application: C2 · OPS shows them under WHAT WAS SENT.
- The RADAR tab that started a HACK carries that form's questions to the server: do not reload or navigate it while a
  form is answering. Use another tab for UI checks.
- After changing `extension/`, bump its version in `extension/manifest.json` and reload the extension once no form is
  answering.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
