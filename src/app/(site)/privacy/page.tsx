import type { Metadata } from 'next';
import { DocLayout, DocSection, PageHero, Points } from '@/components/site/Doc';
import { CONTACT_EMAIL } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Privacy',
  description: 'What RADAR stores about you, why, who processes it, and how to delete it.',
};

const UPDATED = '28 December 2026';

const TOC = [
  { id: 'collect', label: 'WHAT_WE_STORE' },
  { id: 'use', label: 'HOW_IT_IS_USED' },
  { id: 'processors', label: 'PROCESSORS' },
  { id: 'retention', label: 'RETENTION' },
  { id: 'security', label: 'SECURITY' },
  { id: 'choices', label: 'YOUR_CONTROLS' },
  { id: 'draft', label: 'NEW_FEATURES_DRAFT' },
];

export default function PrivacyPage() {
  return (
    <>
      <PageHero
        command="cat /etc/radar/privacy"
        title="PRIVACY"
        lead="RADAR needs your resume to find jobs that fit you. This page says exactly what is stored, what it is used for, and how to remove it. No ads and no selling. An employer gets only the form that is sent to it."
        meta={[
          ['UPDATED', '28.12.2026'],
          ['ADS', 'NONE'],
          ['DATA SOLD', 'NEVER'],
          ['DELETE', 'ANY TIME'],
        ]}
      />
      <DocLayout toc={TOC}>
        <DocSection id="collect" index="01" kicker="WHAT_WE_STORE" title="What RADAR stores">
          <Points
            items={[
              ['ACCOUNT', 'Your email, name and, if you add one, phone number, provided through sign-in.'],
              [
                'RESUME',
                'The text extracted from the PDF you upload, the same text sorted into sections, and a numeric vector of it for matching. The PDF file itself is not kept on RADAR’s server: a copy stays only in your own browser, so the RADAR extension can attach it to an application form you open.',
              ],
              [
                'PREFERENCES',
                'Target roles, skills, the country you live in, cities, experience, dream companies and your settings for the Vault, OVERCLOCK and ZERO-DAY.',
              ],
              [
                'APPLICATION KIT',
                'What you fill in for application forms: phone, current job, notice period, current and expected pay, right to work, sponsorship, relocation, languages, education dates, links and projects, your own notes, story and cover letter, and the answers you teach RADAR. Gender, pronouns, veteran and disability status are there only if you fill them in.',
              ],
              [
                'ACTIVITY',
                'Match scores, what you saved, applied to or dismissed, the stage of each application and your notes on it.',
              ],
              [
                'WRITTEN FOR A JOB',
                'The resume and cover letter made for it, interview, follow-up and skill notes, the answers prepared for its form, and the answers the form was sent with.',
              ],
              [
                'GMAIL',
                'Only if you link it: the address, an encrypted token and, for each mail about an application, its id, the subject line, the name of the sender and what it means. The text of a mail is read to sort it and is not stored. Jobs from your job-alert emails are shown to you alone.',
              ],
              [
                'OUTREACH',
                'What you, or an agent you give a key, log in UPLINK: names, roles, profile links and emails of people, their company, a summary of each message and your notes. The key is stored as a hash with its last 4 characters.',
              ],
            ]}
          />
          <p>RADAR does not collect payment details, and it sets no analytics or advertising cookies.</p>
        </DocSection>

        <DocSection id="use" index="02" kicker="HOW_IT_IS_USED" title="What it is used for">
          <p>
            To score open jobs against your profile, show you the results and fill application forms for you. The RADAR
            extension sends a complete form to that employer after a countdown, which you can stop. RADAR contacts
            employers in no other way and never shares your profile with anyone to recruit you.
          </p>
        </DocSection>

        <DocSection id="processors" index="03" kicker="PROCESSORS" title="Who processes it">
          <Points
            items={[
              ['CLERK', 'Sign-in and sessions.'],
              ['GMAIL', 'Google, if you link an inbox. RADAR can read it until you disconnect it.'],
              [
                'YOUR AI PROVIDERS',
                'Every provider whose key you save in Settings. When one writes for you, it gets your resume, your profile and the job posting.',
              ],
              ['ORACLE CLOUD', 'The server that runs the app, the scheduled scans and the database with your profile.'],
              [
                'GOOGLE GEMINI',
                'Turns job text into vectors for matching. Your resume text is sent to it for that only when you save a Google Gemini key of your own.',
              ],
            ]}
          />
        </DocSection>

        <DocSection id="retention" index="04" kicker="RETENTION" title="How long it is kept">
          <p>
            For as long as your account exists. Deleting your account (user menu → Manage account → Delete account)
            removes everything listed above. Job postings read from your alert emails stay, under a random id that does
            not name you.
          </p>
        </DocSection>

        <DocSection id="security" index="05" kicker="SECURITY" title="How it is protected">
          <Points
            items={[
              ['IN TRANSIT', 'Every connection is encrypted over HTTPS.'],
              ['ACCESS', 'The database is reachable only from RADAR’s server, never directly from a browser.'],
              [
                'RESUME',
                'The resume text stays on the server. Your browser gets the parts a form asks for and the resumes written for a job.',
              ],
            ]}
          />
        </DocSection>

        <DocSection id="choices" index="06" kicker="YOUR_CONTROLS" title="What you control">
          <p>
            Edit or remove any preference, replace your resume or switch off auto-vault in Preferences at any time, or
            delete your account to remove everything.
            {CONTACT_EMAIL && (
              <>
                {' '}
                Questions:{' '}
                <a className="text-phosphor underline-offset-4 hover:underline" href={'mailto:' + CONTACT_EMAIL}>
                  {CONTACT_EMAIL}
                </a>
                .
              </>
            )}
          </p>
          <p className="font-mono text-label tracking-label text-dim">LAST UPDATED {UPDATED.toUpperCase()}</p>
        </DocSection>

        <DocSection id="draft" index="07" kicker="NEW_FEATURES_DRAFT" title="Newer features (draft, owner to review)">
          <p className="font-mono text-label tracking-label text-hud-amber">
            DRAFT · NOT YET REVIEWED BY THE OWNER · THESE FEATURES ARE OFF UNTIL SWITCHED ON
          </p>
          <Points
            items={[
              [
                'YOUR AI KEYS',
                'An AI key you add is checked once with its provider, stored encrypted, and shown back only as its last 4 characters. When that provider writes for you, it gets your resume, your profile and the job posting; a server of your own gets the same. Delete a key in Settings at any time.',
              ],
              [
                'REMEMBERED ANSWERS',
                'Answers you type under NEEDS YOU are kept for your account with a vector of the question, so a later form can reuse them. Pay and your own declarations stay out of this list and are kept with your application kit. Settings > My answers lists the rest and forgets any one.',
              ],
              [
                'OPEN QUESTIONS',
                'A form question RADAR could not answer is kept for your account with the company whose form asked it, so Settings > Open questions can list it and take your answer once. Consents, declarations, pay and questions about one company are never kept. A question leaves the list when you answer or drop it.',
              ],
              [
                'GMAIL DRAFTS',
                'Only if you press CONNECT DRAFTS: RADAR may write reply drafts in your Gmail and tentative events in your Google Calendar. It never sends mail and never invites anyone.',
              ],
              ['RECON', 'Your saved searches and your Yes, No or Later on what they find are stored for your account.'],
              [
                'AUDIT LOG',
                'Changes to plans, features, AI keys and remembered answers are logged with who made them and when, without the keys themselves.',
              ],
            ]}
          />
        </DocSection>
      </DocLayout>
    </>
  );
}
