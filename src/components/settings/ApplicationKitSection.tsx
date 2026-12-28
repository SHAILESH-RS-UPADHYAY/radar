'use client';

import { useEffect, useRef, useState } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import type { ApplicationKit } from '@/types';
import { BRIDGE_HREF } from '@/lib/apply/bridge';
import { turnOnExtension, useExtension, useExtensionOn } from '@/lib/integrations/extension';
import { shareKeptResume, useKeptResume } from '@/lib/apply/client';
import { SENDS_ITSELF } from '@/lib/site';
import { moneyAt } from '@/lib/apply/home';
import { homeOf } from '@/lib/geo/city-companies';

type TextKey = Exclude<
  keyof ApplicationKit,
  | 'needs_sponsorship'
  | 'willing_to_relocate'
  | 'flexible_shifts'
  | 'remote_ok'
  | 'ai_consent'
  | 'voice_notes'
  | 'my_story'
  | 'cover_letter'
  | 'learned'
>;

const GROUPS: { title: string; fields: [TextKey, string, string][] }[] = [
  {
    title: 'NOW',
    fields: [
      ['phone', 'PHONE', '+91 98765 43210'],
      ['current_company', 'CURRENT COMPANY', 'Northwind'],
      ['current_title', 'CURRENT TITLE', 'AI Engineer'],
      ['notice_period', 'NOTICE PERIOD', '30 days'],
    ],
  },
  {
    title: 'PAY',
    fields: [
      ['current_ctc', 'CURRENT CTC', '24 LPA'],
      ['expected_ctc', 'EXPECTED CTC', '32 LPA'],
      ['currency', 'CURRENCY', 'INR'],
      ['expected_eur', 'EXPECTED · JOBS IN EUROS', '35000'],
      ['expected_usd', 'EXPECTED · JOBS IN DOLLARS', '40000'],
      ['work_authorization', 'WORK AUTHORIZATION', 'Authorized to work in India'],
    ],
  },
  {
    title: 'DEGREE',
    fields: [
      ['education_start', 'DEGREE STARTED', '2022-08'],
      ['education_end', 'DEGREE ENDED', '2026-05'],
    ],
  },
  {
    title: 'GATE · NEVER SHOW ME',
    fields: [
      ['deal_breakers', 'DEAL-BREAKERS', 'crypto, night shift, unpaid'],
      ['languages', 'LANGUAGES I WORK IN', 'English, Hindi'],
      ['same_employers', 'SAME EMPLOYER, TWO NAMES', 'Wexler = Spur; Acme = Acme Labs'],
    ],
  },
  {
    title: 'OPTIONAL · EEO (US FORMS)',
    fields: [
      ['gender', 'GENDER', 'Decline to self-identify'],
      ['pronouns', 'PRONOUNS', 'she/her'],
      ['veteran_status', 'VETERAN STATUS', 'Decline to self-identify'],
      ['disability_status', 'DISABILITY STATUS', 'Decline to self-identify'],
    ],
  },
];

/** The fields above in other words for someone who does not live in India: a salary there is no CTC in lakhs. */
const elsewhere = (home: string): Partial<Record<TextKey, [string, string]>> => ({
  phone: ['PHONE', 'With the country code'],
  current_ctc: ['CURRENT PAY A YEAR', '55000'],
  expected_ctc: ['EXPECTED PAY A YEAR', '60000'],
  currency: ['CURRENCY', moneyAt(home) || 'USD'],
  work_authorization: ['WORK AUTHORIZATION', 'Citizen, or work permit until 2028-05'],
  languages: ['LANGUAGES I WORK IN', 'English'],
});

const field =
  'w-full border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-sm text-phosphor placeholder:text-dim focus:border-phosphor/70 focus:outline-none';
const label = 'mb-2 block font-mono text-label tracking-label text-dim';

/** The switch for an extension that is off. It goes once the extension says it is on. */
function TurnItOn() {
  const [silent, setSilent] = useState(false);
  return (
    <div className="my-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <button
        type="button"
        onClick={() => {
          turnOnExtension();
          setTimeout(() => setSilent(true), 2000);
        }}
        className="border border-phosphor bg-phosphor px-4 py-2.5 font-mono text-label font-bold tracking-label text-black transition-colors hover:bg-phosphor-hi"
      >
        TURN IT ON
      </button>
      <span role="status" className="text-sm text-hud-amber">
        {silent
          ? 'The extension did not answer. Check that it is enabled in chrome://extensions, then reload this page (F5).'
          : 'The extension is off: it opens no form and fills nothing until you turn it on.'}
      </span>
    </div>
  );
}

/**
 * CONFIG://05 — the answers application forms ask for again and again, saved once. ↯ HACK fills forms from it, the AI
 * drafts the rest in your voice, and the RADAR FILL bookmark puts them into the employer's form. `kit` is null until
 * migration 009 has run.
 */
export function ApplicationKitSection({
  kit,
  country,
  onSave,
}: {
  kit: ApplicationKit | null;
  /** The country you live in. */
  country: string;
  onSave: (next: ApplicationKit) => void;
}) {
  // Only the answers this panel shows count (learned answers live in the same object but are not fields here).
  const keys = [
    ...GROUPS.flatMap((g) => g.fields.map(([k]) => k)),
    'needs_sponsorship',
    'willing_to_relocate',
    'voice_notes',
    'my_story',
    'cover_letter',
  ] as const;
  const set = kit ? keys.filter((k) => kit[k]).length : 0;
  const home = homeOf(country);
  const words = home === 'india' ? {} : elsewhere(home);
  const extension = useExtension();
  const on = useExtensionOn();
  // The resume PDF kept in this browser (set when you upload it): attached when a job has no tailored resume.
  const resumeFile = useKeptResume();
  // The extension keeps its own copy for every RADAR address; hand it one uploaded before it was installed.
  useEffect(() => {
    if (extension && resumeFile) void shareKeptResume();
  }, [extension, resumeFile]);
  // React refuses javascript: links in JSX; the bookmark's href is set on the element directly.
  const bridge = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    bridge.current?.setAttribute('href', BRIDGE_HREF);
  }, [kit]);

  return (
    <HudPanel
      id="kit"
      label="CONFIG://05 · APPLICATION_KIT"
      status={kit ? `${set} / ${keys.length} SET` : 'NEEDS MIGRATION'}
      tone={!kit ? 'warn' : set >= 6 ? 'ok' : 'idle'}
      className="min-w-0 scroll-mt-24 xl:col-span-2"
    >
      <p className="-mt-1 mb-5 text-sm leading-relaxed text-dim">
        What application forms keep asking. Saved once, ↯ HACK answers every form from it; the AI drafts only what this
        does not cover, in your words.
      </p>

      {!kit ? (
        <p className="break-words font-mono text-sm text-hud-amber">
          Run supabase/migrations/009_sources_apply_kit.sql once, then the kit can be saved here.
        </p>
      ) : (
        <div className="space-y-6">
          {GROUPS.map((g) => (
            <fieldset key={g.title}>
              <legend className="mb-3 font-mono text-label tracking-label text-phosphor-low">{g.title}</legend>
              <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {g.fields.map(([k, name, placeholder]) => (
                  <label key={k}>
                    <span className={label}>{words[k]?.[0] ?? name}</span>
                    <input
                      key={kit[k]}
                      defaultValue={kit[k]}
                      placeholder={words[k]?.[1] ?? placeholder}
                      onBlur={(e) => e.target.value.trim() !== kit[k] && onSave({ ...kit, [k]: e.target.value.trim() })}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      className={field}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}

          <fieldset>
            <legend className="mb-3 font-mono text-label tracking-label text-phosphor-low">WORK</legend>
            <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {(
                [
                  ['needs_sponsorship', 'NEED VISA SPONSORSHIP?'],
                  ['willing_to_relocate', 'OPEN TO RELOCATING?'],
                  ['flexible_shifts', 'ANY SHIFT IS FINE?'],
                  ['remote_ok', 'OPEN TO REMOTE ROLES?'],
                  ['ai_consent', 'OK WITH AI SCREENING?'],
                ] as const
              ).map(([k, name]) => (
                <label key={k}>
                  <span className={label}>{name}</span>
                  <select
                    value={kit[k]}
                    onChange={(e) => onSave({ ...kit, [k]: e.target.value as ApplicationKit[typeof k] })}
                    className={field}
                  >
                    <option value="">— not set</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className={label}>IN YOUR OWN WORDS</span>
            <textarea
              key={kit.voice_notes}
              defaultValue={kit.voice_notes}
              maxLength={1500}
              rows={4}
              placeholder="Facts and phrasing the AI may use: what you are proud of, why you build, how you describe your work. Plain sentences, no bullet points needed."
              onBlur={(e) =>
                e.target.value.trim() !== kit.voice_notes && onSave({ ...kit, voice_notes: e.target.value.trim() })
              }
              className={field + ' resize-y leading-relaxed'}
            />
          </label>

          <label className="block">
            <span className={label}>MY STORY · FOR NOTES TO THE HIRING TEAM</span>
            <textarea
              key={kit.my_story}
              defaultValue={kit.my_story}
              maxLength={1500}
              rows={4}
              placeholder="What you are good at and the tools you built for yourself. Boxes like Message to the hiring team, Anything else and Why you get a short note told from this, in new words for each job. Leave it empty and they get your cover letter or stay yours."
              onBlur={(e) =>
                e.target.value.trim() !== kit.my_story && onSave({ ...kit, my_story: e.target.value.trim() })
              }
              className={field + ' resize-y leading-relaxed'}
            />
          </label>

          <label className="block">
            <span className={label}>YOUR COVER LETTER</span>
            <textarea
              key={kit.cover_letter}
              defaultValue={kit.cover_letter}
              maxLength={5000}
              rows={8}
              placeholder="Paste a letter that fits any job, starting with Dear Hiring Team. Every form that asks for a cover letter gets it, with the company named in the greeting. Leave it empty and RADAR writes one for each job."
              onBlur={(e) =>
                e.target.value.trim() !== kit.cover_letter && onSave({ ...kit, cover_letter: e.target.value.trim() })
              }
              className={field + ' resize-y leading-relaxed'}
            />
          </label>

          <div
            className={
              'border p-4 ' +
              (extension ? 'border-phosphor/50 bg-phosphor/[0.04]' : 'border-dashed border-hud-amber/40')
            }
          >
            <p className="font-mono text-label tracking-label text-phosphor-low">
              EXTENSION://RADAR-AUTO-FILL ·{' '}
              <span className={extension ? 'text-phosphor' : 'text-hud-amber'}>
                {extension ? 'CONNECTED v' + extension : 'NOT INSTALLED'}
              </span>
              {on !== null && (
                <span role="status">
                  {' · '}
                  <span className={on ? 'text-phosphor' : 'text-hud-red'}>{on ? 'ON' : 'OFF'}</span>
                </span>
              )}
            </p>
            {on === false && <TurnItOn />}
            <p className="mt-1 text-sm leading-relaxed text-dim">
              {extension
                ? `↯ HACK on any card opens the form already filled: your details, every question answered, Yes/No and dropdowns picked, your PDF attached. ${SENDS_ITSELF} RADAR logs it.`
                : 'Chrome → chrome://extensions → turn on Developer mode → Load unpacked → pick the extension folder of this repo. Then every card gets ↯ HACK.'}
            </p>
            {resumeFile !== undefined && (
              <p className="mt-2 font-mono text-label tracking-label">
                <span className="text-dim">RESUME PDF IN THIS BROWSER · </span>
                {resumeFile ? (
                  <span className="text-phosphor">{resumeFile}</span>
                ) : (
                  <span className="text-hud-amber">NONE: upload your resume once in RESUME above, so forms get it</span>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3 border border-dashed border-phosphor/30 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-label tracking-label text-phosphor-low">
                BRIDGE://RADAR-FILL · NO EXTENSION NEEDED
              </p>
              <p className="mt-1 text-sm leading-relaxed text-dim">
                Drag this to your bookmarks bar once. On an application page: INFILTRATE → COPY FILL PACKET, then click
                it. It fills the form and marks Submit; it never presses it.
              </p>
            </div>
            <a
              ref={bridge}
              onClick={(e) => e.preventDefault()}
              draggable
              title="Drag me to your bookmarks bar"
              className="shrink-0 cursor-grab border border-phosphor bg-phosphor/10 px-5 py-2.5 text-center font-mono text-xs font-bold tracking-label text-phosphor shadow-[0_0_20px_rgb(var(--glow)/0.25)] active:cursor-grabbing"
            >
              ↯ RADAR FILL
            </a>
          </div>
        </div>
      )}
    </HudPanel>
  );
}
