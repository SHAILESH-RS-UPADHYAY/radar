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
                'The text extracted from the PDF you upload, and a numeric vector of that text for matching. The PDF file itself is not kept on RADAR’s server: a copy stays only in your own browser, so the RADAR extension can attach it to an application form you open.',
              ],
              [
                'PREFERENCES',
                'Target roles, skills, cities, experience, dream companies and your auto-vault settings.',
              ],
              ['ACTIVITY', 'Match scores and what you saved, applied to or dismissed.'],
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
            removes your profile, resume, preferences and matches.
          </p>
        </DocSection>

        <DocSection id="security" index="05" kicker="SECURITY" title="How it is protected">
          <Points
            items={[
              ['IN TRANSIT', 'Every connection is encrypted over HTTPS.'],
              ['ACCESS', 'The database is reachable only from RADAR’s server, never directly from a browser.'],
              ['RESUME', 'After upload, the resume text stays on the server and is not sent back to your browser.'],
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
                'Answers you type under NEEDS YOU are kept for your account with a vector of the question, so a later form can reuse them. Pay and your own declarations are never kept. Settings > My answers lists them and forgets any one.',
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
