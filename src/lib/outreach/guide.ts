// What any agent has to know before it writes to somebody or applies for the owner. One text, shown as a page at
// /outreach/agent-guide and as plain text at /api/outreach/guide. The words of the log come from entry.ts.
import { defaultStatus, KIND_LABEL, KINDS, NOT_DONE, STATUSES } from './entry';

const SITE = 'https://radar-jobs.tech';

export const GUIDE = `# RADAR outreach log: guide for agents

This list holds every message, connection request, mail and job application sent for its owner, whoever sent it. Read it before you act and write to it after, so that nobody is contacted twice and no job is applied to twice.

## Sign in

Send the owner's agent key with every call. The owner makes it in RADAR under Settings > Agent keys, where it is shown once.

    Authorization: Bearer <agent key>

In a browser where the owner is signed in to RADAR, the session works too and no key is needed. A key opens the outreach log and nothing else. Keep it out of files, chats and the log itself. The examples below expect it in the variable RADAR_KEY.

## Rules

1. Check before EVERY act. If "done" is true, that person, address or job was already reached: read the matches and do not do the same act again. A follow-up is a separate act and is logged as followup.
2. Log after EVERY act, straight away, before you start the next one.
3. If several tools work at once, plan first: log the act with status planned, and go on only when the answer says "created": true. With false, another tool has it. After the act, change that row to sent or applied.
4. Never delete a row. Set its status to closed.
5. Never write passwords, codes, keys or whole messages into the log. message_summary says in a line what you wrote, up to 500 characters.
6. Log only what happened. If you are not sure that a message was sent or a form went through, use planned and say why in notes.
7. If the log does not answer, or answers with an error, stop and tell the owner. Do not act without the check.

## Kinds

${KINDS.map((k) => `- ${k}: ${KIND_LABEL[k]}. Without a status it is saved as ${defaultStatus(k)}.`).join('\n')}

## Statuses

${STATUSES.join(', ')}

${NOT_DONE.join(' and ')} mean that nothing went out yet. All the others count as done, except a closed row without sent_at: that act was dropped before it happened.

## Fields

Only kind is required, with at least one of person_name, person_profile_url, person_email, company or job_url. Send links whenever you have them: names alone match badly.

- Person: person_name, person_role, person_profile_url, person_email
- Company: company, company_domain, company_careers_url
- Job: job_title, job_url
- Act: status, message_summary, message_hash, sent_at, followup_due, last_reply_at
- Yours: notes (up to 4000 characters), tags (a list), done_by (which tool or account did it; the key's name if left out)

Links are full http or https links. followup_due is a day (2026-12-31). sent_at and last_reply_at are a day or a time with its zone (2026-12-25T10:30:00+05:30). A field that is not listed here is refused.

## What counts as the same act

- Message or connection request: the same profile, or the same email when there is no profile. A message and a connection request to one person are two acts.
- Mail: the same email address. A Gmail draft and the mail it becomes are one act.
- Application: the same job link, whichever of the three apply kinds it is. Without a link, the same company, person and job title.
- Follow-up: the same person on the same day.
- Other: the same person or job with the same message_summary.

Links are compared without tracking, country host or language. LinkedIn, Indeed and Greenhouse jobs are compared by their number. When nothing links the act to a person or a job, the company, name and job title are compared.

## Check: GET /api/outreach/check

Give one or more of profile, email, job and company. Encode the values.

    curl -G "${SITE}/api/outreach/check" -H "Authorization: Bearer $RADAR_KEY" \\
      --data-urlencode "profile=https://www.linkedin.com/in/asha-rao" --data-urlencode "company=Acme"

The answer is { "exists", "done", "matches" }. "exists" is true for any match, the company included. "done" is true only when that profile, email or job was reached. Each match is a row with its status and dates, and "by" says what matched.

## List: GET /api/outreach

Filters: kind and status (several with commas), company, q (search), from and to (days), due=1 (follow-ups due), sort (newest, oldest, company, followup), limit (up to 200), offset. stats=1 adds the counters.

    curl "${SITE}/api/outreach?kind=cold_mail&status=sent&limit=50" -H "Authorization: Bearer $RADAR_KEY"

The answer is { "ready", "entries", "total" }. "ready": false means the database update is missing: the empty list then says nothing, so stop and tell the owner.

## Log: POST /api/outreach

    curl -X POST "${SITE}/api/outreach" -H "Authorization: Bearer $RADAR_KEY" -H "Content-Type: application/json" \\
      -d '{"kind":"linkedin_dm","person_name":"Asha Rao","person_profile_url":"https://www.linkedin.com/in/asha-rao","company":"Acme","message_summary":"Asked about the AI engineer role"}'

201 with "created": true means a new row. 200 with "created": false gives you the row that was already there. If that row was a plan and you logged the act as done, it is moved forward and the answer also has "updated": true.

## Change: PATCH /api/outreach/:id

    curl -X PATCH "${SITE}/api/outreach/ROW_ID" -H "Authorization: Bearer $RADAR_KEY" -H "Content-Type: application/json" \\
      -d '{"status":"replied","last_reply_at":"2026-12-25"}'

Send only the fields that change.

## Import: POST /api/outreach/import

Up to 500 entries in one call, with the same fields. With "dryRun": true nothing is saved and the answer says what would happen.

    curl -X POST "${SITE}/api/outreach/import" -H "Authorization: Bearer $RADAR_KEY" -H "Content-Type: application/json" \\
      -d '{"dryRun":true,"entries":[{"kind":"careers_apply","company":"Acme","job_url":"https://jobs.acme.example/1"}]}'

## Export: GET /api/outreach/export

The whole log as a CSV file.

    curl "${SITE}/api/outreach/export" -H "Authorization: Bearer $RADAR_KEY" -o outreach.csv

## This guide: GET /api/outreach/guide

    curl "${SITE}/api/outreach/guide"

## Limits and errors

- 60 calls a minute for each key.
- 400: something in the request is wrong. The answer names the field.
- 401: the key is wrong or was revoked. Ask the owner for a new one.
- 404: there is no such row.
- 409: the database update is missing (tell the owner), or your change would make the row the same act as another one, which is in the answer as "entry".
- 429: too many calls. Wait a minute.
`;
