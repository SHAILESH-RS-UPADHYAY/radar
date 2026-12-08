<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Applying to jobs through RADAR

These rules hold for every session and every Claude account that applies to jobs for the owner.

- RADAR's extension fills the forms. Start each application with ↯ HACK on a Discovery or Vault card and let the
  extension fill it. Never type into the employer's form yourself (Claude in Chrome or any other tool).
- When the extension cannot answer a question, it lists it under NEEDS YOU in its panel. Answer there: the box fills
  the form field and RADAR learns the answer for every later form.
- When the extension fills something wrong, press HOLD on the fuse before it sends, fix the answer through NEEDS YOU,
  and fix the cause in the code (`extension/`, `src/lib/apply/`) so the next form is right. Consents and any other
  checkbox behaviour are changed in the extension's code, never by ticking them by hand.
- Before a form sends, read every answer: facts must match the owner's materials, and written answers keep a light,
  true-fact humour. A wrong answer is held, never sent.
- HACK's fuse starts held while the extension popup's REVIEW BEFORE SEND switch is on (the default): read every
  answer, then press SEND NOW. With the switch off the fuse sends by itself 60 s after pre-flight passes, so press HOLD
  the moment it lights unless you have read the form already.
- Every sent form's answers are kept on its application: C2 · OPS shows them under WHAT WAS SENT.
- The RADAR tab that started a HACK carries that form's questions to the server: do not reload or navigate it while a
  form is answering. Use another tab for UI checks.
- After changing `extension/`, bump its version in `extension/manifest.json` and reload the extension once no form is
  answering.
