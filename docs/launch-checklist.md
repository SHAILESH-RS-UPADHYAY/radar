# Launch checklist (batch 08)

Draft, owner to review. Tick each box on the server or in the browser; nothing here runs by itself.

## Before switching any flag on

- [ ] Back up the database (Supabase dashboard → Database → Backups, or `pg_dump`).
- [ ] Apply migrations 035 to 049 in order (see "Server steps" in `docs/radar-upgrade-log.md`). After each one:
      `NOTIFY pgrst, 'reload schema';` is already inside the file.
- [ ] `curl -s https://radar-jobs.tech/api/health` shows `"ok": true` and the commit you expect in `"version"`.
- [ ] Response headers on any page include `strict-transport-security`, `content-security-policy:
frame-ancestors 'none'…`, `x-content-type-options: nosniff` (`curl -sI https://radar-jobs.tech`).

## Env vars (`.env.production` on the server, then `pm2 restart radar --update-env`)

- [ ] `RADAR_ADMIN_EMAIL` = your sign-in email (admin page, owner-only answers).
- [ ] `RADAR_KEY_ENC_KEY` = 32+ random characters (`openssl rand -base64 32`), before `byo_keys`.
- [ ] Optional: `JSEARCH_API_KEY`, `RADAR_JSEARCH_DAILY`, `RADAR_JSEARCH_USER_DAILY`,
      `RADAR_IMPORT_PER_RUN`, `RADAR_IMPORT_SHARE`, `RADAR_RECON_EVERY_H`, `RADAR_TIME_ZONE`.
- [ ] Remove `PINECONE_API_KEY` and `PINECONE_INDEX_NAME` (unused since pgvector).

## Flags, one at a time (`RADAR_FLAGS=a,b,c`, or per account from /admin/users)

For each: switch it on, reload the page it touches, check it, watch `pm2 logs radar` for 5 minutes.

- [ ] `plans` → Settings shows CONFIG://00 · PLAN; /admin/users lists accounts.
- [ ] `ai_feeds`, `more_sources`, `board_import`, `jsearch` → /admin/sources shows rows per provider after a run.
- [ ] `byo_keys` → Settings > AI keys (`/settings#ai-keys`) saves a key, shows its last 4 only, and keeps the order you
      give the keys. An OVERCLOCK then moves "Last used" on the first one.
      From then on an account without a key has no AI (docs/batch-16-plan.md).
- [ ] `answer_memory` → Settings > My answers lists your kit's answers once.
- [ ] `scout` → Recon (internal name: scout): the dashboard shows ◎ RECON, /recon saves a search (old /scout links
      redirect there), with every filter once 045 is applied;
      every deploy starts its worker (pm2 app `radar-recon`), and after the first run `/api/health` shows
      `recon.lastRunAt`.
- [ ] `mail_drafts` → only after the Google scopes below; CONNECT DRAFTS, then an interview mail leaves a draft.

## Google (only for mail_drafts)

- [ ] Google Cloud console → APIs & Services → OAuth consent screen → Data access: add
      `https://www.googleapis.com/auth/gmail.compose` and `https://www.googleapis.com/auth/calendar.events`.
- [ ] Enable the Google Calendar API for the same project.

## Extension

- [ ] Reload the extension (chrome://extensions → RADAR → reload) once no form is answering; version 1.61.0.
- [ ] One HACK on a saved form copy, read every answer, HOLD before send.

## Phone

- [ ] Install the PWA on Android, share a job link to RADAR, check Assist opens.
- [ ] Firefox: load `radar-extension-firefox.zip` at about:debugging and open one form.

## Rollback

- [ ] A bad deploy: the workflow puts the previous commit back by itself; otherwise `git reset --hard <sha>` on
      the server, `npm run build`, `pm2 restart radar`, and for the worker (one of the two names is always missing):
      `pm2 delete radar-scout; pm2 delete radar-recon; pm2 start ecosystem.config.js && pm2 save`.
- [ ] A bad flag: remove it from `RADAR_FLAGS` and restart. A bad migration: its `-- ROLLBACK` block, in reverse order.
