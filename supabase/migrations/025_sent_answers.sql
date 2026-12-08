-- What each application form held when it was sent: question → answer pairs from the extension's snapshot, taken
-- just before Submit (src/lib/apply/sent.ts). C2 · OPS shows it under WHAT WAS SENT. Secrets and files never land here.
alter table public.match_scores add column if not exists sent_answers jsonb;
