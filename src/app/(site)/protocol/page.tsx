import type { Metadata } from 'next';
import { CodeBlock, DataTable, DocLayout, DocSection, PageHero, Points } from '@/components/site/Doc';
import { SIM_BAND } from '@/lib/ai/embeddings';
import { SKILL_ALIASES } from '@/lib/scraper/utils';
import { SCAN_HOURS, VECTOR_DIMS } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Protocol',
  description: 'How RADAR scores a job, when a match enters your Vault, and how the data stays fresh.',
};

const TOC = [
  { id: 'scoring', label: 'SCORING' },
  { id: 'signals', label: 'SIGNALS' },
  { id: 'lifecycle', label: 'LIFECYCLE' },
  { id: 'auto-vault', label: 'AUTO_VAULT' },
  { id: 'freshness', label: 'FRESHNESS' },
  { id: 'privacy', label: 'PRIVACY' },
];

const [LOW, HIGH] = SIM_BAND;
const SCORE = `similarity = cos(resume, job)                  # gemini-embedding-001 · ${VECTOR_DIMS}-d
meaning    = clamp((similarity - ${LOW}) / ${(HIGH - LOW).toFixed(2)}) x 100
skills     = |yours ∩ job's| / |job's| x 100

score  = 0.6 x meaning + 0.4 x skills          # skills weigh less when the job lists one or two
         # meaning alone when the job or your profile lists no skills
score += 10   title contains one of your target roles
score +=  6   startup   |  +3 growth company
score +=  5   in one of your cities   |  +3 remote, and you want remote
score -= 10   remote you did not ask for   |  -25 anywhere else
score +=  5   posted in the last 4 days   |  -5 after 45 days  |  -10 after 90
score +=  5   entry-level role and you have 2 years or less
score +=  6   senior role and you have 5 years or more
score  = min(score, 100)                       # what follows comes off after this cap
score -= 40   asks 5+ years and you have fewer than 4
score -= 25   asks 3-5 years and you have fewer than 2   |  -10 with 2
score -= 25   a senior title and you have fewer than 3 years
score -= 40   a staff title and you have fewer than 6 years
score -= 25   entry-level role and you have 3 or 4 years   |  -40 with 5 or more
score -= 15   asks 1-3 years and you have 6 or more
score  = round(max(score, 0))`;

const LIFECYCLE = `  NEW ──save / auto-vault──▶ SAVED ──apply──▶ APPLIED
   │                          │
   └──── not for me ──────────┴──── remove ──▶ DISMISSED

  APPLIED ──back to vault──▶ SAVED      DISMISSED ──undo within 14 days──▶ NEW`;

export default function ProtocolPage() {
  const skills = Object.keys(SKILL_ALIASES).length;
  return (
    <>
      <PageHero
        command="cat /etc/radar/protocol.rfc"
        title="PROTOCOL"
        lead="The rules RADAR follows to decide what is worth your time: how a job is scored, when it moves into your Vault, and how the data stays fresh. Everything here mirrors the code that runs it."
        meta={[
          ['SPEC', 'RFC-0001'],
          ['SCALE', '0-100'],
          ['VAULT BAR', '80%'],
          ['SKILLS', String(skills)],
        ]}
      />

      <DocLayout toc={TOC}>
        <DocSection id="scoring" index="01" kicker="SCORING" title="One number, zero guesswork">
          <p>
            Every open job is scored against your profile on a 0-100 scale. The base is a blend of meaning and skills;
            role, seniority and location then move it up or down.
          </p>
          <CodeBlock label="src/lib/ai/matcher.ts" status="SPEC">
            {SCORE}
          </CodeBlock>
          <p>
            Why stretch the similarity? The model packs its scores into a narrow band: unrelated text still lands near{' '}
            {LOW}, strong matches around {HIGH}. Stretching that band onto 0-100 makes the difference visible. Each
            resume is first moved by a small amount of its own, so all of them are read on one scale.
          </p>
          <p>
            The vector of your resume is made with your own Gemini key. Without one, RADAR matches by keywords: meaning
            is 65 when the title contains one of your target roles, and 25 when it does not. Of the rules about years,
            at most one applies to a job.
          </p>
        </DocSection>

        <DocSection id="signals" index="02" kicker="SIGNALS" title="What RADAR looks at">
          <DataTable
            label="SIGNAL MATRIX"
            head={['SIGNAL', 'READ FROM', 'EFFECT']}
            rows={[
              ['meaning', 'Resume vs job description embeddings', '60% of the base'],
              [
                'skills',
                `${skills} canonical skills, alias-aware (ReactJS = React, k8s = Kubernetes)`,
                'up to 40% of the base',
              ],
              ['target role', 'Preferences → Target roles', '+10'],
              ['seniority', 'The years the posting asks for, or its title when it names none', '-40 to +6'],
              ['company', 'Whether it is a startup or a growth company', '0 to +6'],
              ['location', 'Your cities vs the job location, with aliases (Bengaluru = Bangalore)', '-25 to +5'],
              ['freshness', 'When the posting went up: early applicants get read', '-10 to +5'],
            ]}
          />
          <p>
            Until you confirm your own skills in Preferences, the skills found in your resume are used. A job that lists
            no recognisable skills is judged on meaning alone, so it can never outrank a real match just by being vague.
          </p>
        </DocSection>

        <DocSection id="lifecycle" index="03" kicker="LIFECYCLE" title="Where a match can go">
          <CodeBlock label="match_scores.status" status="STATE MACHINE">
            {LIFECYCLE}
          </CodeBlock>
          <Points
            items={[
              ['NEW', 'Shown in Discovery, sorted by score, split into Dream, Recommended and Startups.'],
              ['SAVED', 'In your Vault, saved by you or by auto-vault.'],
              [
                'APPLIED',
                'In C2 · OPS. A job moves here when the employer confirms your form, when you close the tab of a filled form, when Gmail finds the confirmation, or when you press MARK APPLIED.',
              ],
              ['DISMISSED', 'Hidden, and no rescore brings it back. C2 · OPS lists the last 14 days with UNDO.'],
            ]}
          />
        </DocSection>

        <DocSection id="auto-vault" index="04" kicker="AUTO_VAULT" title="When a match saves itself">
          <Points
            items={[
              ['RULE', 'After a scan, a match still NEW with a score at or above your threshold becomes SAVED.'],
              [
                'LEFT OUT',
                'Roles that ask for more years than you have, jobs you would have to move abroad for, early estimates, and roles you already applied to.',
              ],
              ['THRESHOLD', '80 by default; anything from 40 to 95 in Preferences. Auto-vault can be switched off.'],
              [
                'VERIFIED',
                'A job-board posting has its apply link opened first; a closed one never enters the Vault. Company ATS feeds only list open roles.',
              ],
              [
                'OVERCLOCK',
                'Optional: the AI tailors your resume for 50-79% matches (a daily cap you set); a projection at or above your bar moves the job into the Vault with that CV attached.',
              ],
              [
                'RESPECT',
                'Only NEW matches are promoted. Rescoring updates the score and the reasons, never a status you set.',
              ],
            ]}
          />
        </DocSection>

        <DocSection id="freshness" index="05" kicker="FRESHNESS" title="Keeping the feed honest">
          <Points
            items={[
              [
                'CADENCE',
                `The server's crontab starts a scrape and match every ${SCAN_HOURS} hours, from 02:30 UTC. Four times a day, an hour after a scan, it checks the postings again, reads Gmail and runs auto-OVERCLOCK. Discovery runs five times a day; startup directories are re-read every 48h.`,
              ],
              [
                'CHANGE DETECTION',
                'A sha1 hash of title, location, apply link and description (whitespace ignored). Unchanged jobs are not re-embedded.',
              ],
              [
                'TAKEDOWNS',
                'A role its company no longer lists is closed after 10 hours. Workday, Amazon and SmartRecruiters are read in part, so there it takes a week, and on a job board 5 days. A closed job loses its vector and leaves your lists.',
              ],
              [
                'RE-CHECKED',
                'Four times a day job-board postings are opened again, those in your Vault first, then Discovery. One that has closed leaves both.',
              ],
              ['BUDGET', 'About 285 seconds per run; big employers are capped at 150 roles each.'],
            ]}
          />
        </DocSection>

        <DocSection id="privacy" index="06" kicker="PRIVACY" title="What happens to your data">
          <Points
            items={[
              [
                'RESUME',
                'Parsed on the server and used for matching. Your browser gets the parts a form asks for and the resumes written for a job.',
              ],
              [
                'ACCESS',
                'The database is only reached from the server. Your browser talks to RADAR’s own API, authenticated by Clerk on every call.',
              ],
              [
                'CONTROL',
                'Edit skills, roles, cities, companies or your resume in Preferences; the next scan uses them.',
              ],
              [
                'GMAIL',
                'Optional and read-only. RADAR reads recruiter replies and job alerts. Of a reply it keeps the subject line, the sender and what it means, never the text. The token is encrypted (AES-256-GCM) and revoked when you disconnect.',
              ],
            ]}
          />
        </DocSection>
      </DocLayout>
    </>
  );
}
