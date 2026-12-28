import type { Metadata } from 'next';
import { DocLayout, DocSection, PageHero, Points } from '@/components/site/Doc';
import { HudPanel } from '@/components/hud/Hud';
import { InstallButton } from '@/components/site/InstallButton';
import { SENDS_ITSELF } from '@/lib/site';
import ext from '../../../../extension/manifest.json';

export const metadata: Metadata = {
  title: 'Install',
  description: 'Install RADAR as an app on your phone or computer, and add the RADAR extension to Chrome.',
};

const TOC = [
  { id: 'app', label: 'THE_APP' },
  { id: 'extension', label: 'THE_EXTENSION' },
];

const STEPS: [string, string, string][] = [
  ['DOWNLOAD', 'Press the green DOWNLOAD EXTENSION button above.', 'radar-extension.zip is in your Downloads folder'],
  [
    'UNZIP',
    'Right-click radar-extension.zip → Extract All (Mac: double-click). Leave the folder where it is: Chrome reads the extension from it, so moving or deleting it switches the extension off.',
    'A normal folder called radar-extension',
  ],
  [
    'OPEN EXTENSIONS',
    'Type chrome://extensions in the address bar and press Enter (Edge: edge://extensions).',
    'A page titled Extensions',
  ],
  [
    'DEVELOPER MODE',
    'Turn on the Developer mode switch (top right in Chrome, left side in Edge). It only allows adding an extension from a folder.',
    'Three new buttons appear',
  ],
  [
    'LOAD IT',
    'Click Load unpacked, select the radar-extension folder, press Select Folder.',
    'A RADAR · Auto-Fill card appears',
  ],
  ['CHECK', 'Go back to the RADAR dashboard and press F5.', 'Every job card shows a ↯ HACK button'],
  [
    'ADD YOUR RESUME',
    'Once: open Preferences and upload your resume PDF in this same browser. It stays on your computer.',
    'Forms get your resume attached',
  ],
];

const chip = 'border border-phosphor/30 bg-black px-3 py-1.5 font-mono text-label text-phosphor';
/** Tiny mock of what each step looks like on screen. */
const VISUALS = [
  <div key="dl" className="flex items-center gap-3">
    <span className="grid size-12 place-items-center border border-phosphor/40 font-mono text-label font-bold text-phosphor">
      ZIP
    </span>
    <span className="font-mono text-label text-dim">radar-extension.zip</span>
    <span className="animate-bounce text-phosphor">⤓</span>
  </div>,
  <div key="unzip" className="flex items-center gap-3 font-mono text-label">
    <span className="border border-phosphor/20 px-2 py-1 text-dim">.zip</span>
    <span className="text-phosphor">→</span>
    <span className="border border-phosphor/50 bg-phosphor/10 px-2 py-1 text-phosphor">▤ radar-extension/</span>
  </div>,
  <div
    key="addr"
    className="flex w-64 items-center gap-2 rounded-full border border-phosphor/25 bg-black px-3 py-1.5 font-mono text-label"
  >
    <span className="text-dim">⌕</span>
    <span className="text-white">chrome://extensions</span>
    <span className="h-3.5 w-px animate-pulse bg-phosphor" />
  </div>,
  <div key="dev" className="flex items-center gap-3 font-mono text-label text-white">
    Developer mode
    <span className="relative h-5 w-9 rounded-full bg-phosphor shadow-[0_0_12px_rgb(var(--glow)/0.5)]">
      <span className="absolute right-0.5 top-0.5 size-4 rounded-full bg-black" />
    </span>
  </div>,
  <div key="load" className="flex items-center gap-3">
    <span className={chip}>Load unpacked</span>
    <span className="text-phosphor">→</span>
    <span className="border border-phosphor/40 bg-phosphor/[0.06] px-3 py-1.5 font-mono text-label text-white">
      RADAR · Auto-Fill
    </span>
  </div>,
  <span
    key="hack"
    className="bg-phosphor px-4 py-2 font-mono text-xs font-bold tracking-label text-black shadow-[0_0_24px_rgb(var(--glow)/0.55)]"
  >
    ↯ HACK
  </span>,
  <div key="pdf" className="flex items-center gap-3 font-mono text-label">
    <span className="grid size-12 place-items-center border border-phosphor/40 text-label font-bold text-phosphor">
      PDF
    </span>
    <span className="text-phosphor">→</span>
    <span className="text-dim">Preferences · resume.pdf</span>
    <span className="text-phosphor">✓</span>
  </div>,
];

const CARDS: [string, string[], 'ok' | 'info' | 'warn'][] = [
  [
    'HOW://TO_USE',
    [
      'Press ↯ HACK on a job: the form opens in a new tab, already filled.',
      'Read it while its 60 second clock runs. HOLD stops the clock, SEND NOW sends the form.',
      'Keep the RADAR tab open while the form fills.',
    ],
    'ok',
  ],
  [
    'FIX://NO_HACK_BUTTON',
    [
      'Refresh the dashboard once more.',
      'Check the RADAR · Auto-Fill card is switched on (blue).',
      'Check the radar-extension folder is still where you unzipped it.',
      'Chrome says "Disable developer mode extensions"? Press Cancel.',
    ],
    'warn',
  ],
  [
    'UPDATE',
    [
      'Download the new zip and unzip it over the old folder.',
      'Press the round reload arrow on the RADAR · Auto-Fill card.',
    ],
    'info',
  ],
  ['REMOVE', ['Press Remove on the RADAR · Auto-Fill card. Nothing else on your computer changes.'], 'info'],
];

export default function InstallPage() {
  return (
    <>
      <PageHero
        command="./install --everywhere"
        title="INSTALL"
        lead="RADAR runs in the browser, so there is nothing to sign up for twice. Install it as an app for a home-screen icon and a window of its own, and add the extension to fill application forms in one click."
        meta={[
          ['APP', 'PHONE · PC · MAC'],
          ['EXTENSION', 'v' + ext.version],
          ['STORE', 'NOT NEEDED'],
          ['PRICE', 'FREE'],
        ]}
      />
      <DocLayout toc={TOC}>
        <DocSection id="app" index="01" kicker="THE_APP" title="RADAR as an app">
          <HudPanel label="INSTALL://APP" tone="ok" bodyClassName="px-inset py-6">
            <p className="mb-5 text-sm leading-relaxed text-dim">
              Same account, same jobs, same look. It opens in its own window, sits on your home screen or taskbar, and
              updates by itself.
            </p>
            <InstallButton />
            <div className="mt-6 border-t border-phosphor/15 pt-5">
              <p className="mb-3 text-sm leading-relaxed text-dim">
                Prefer a file on Android? Download the APK, open it, and allow your browser to install apps when your
                phone asks. It is the same RADAR, full screen.
              </p>
              <a
                href="/radar.apk"
                download
                className="inline-block border border-phosphor/50 px-6 py-3 font-mono text-xs font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10"
              >
                ⤓ DOWNLOAD ANDROID APK (1.3 MB)
              </a>
            </div>
          </HudPanel>
          <div className="mt-8">
            <Points
              items={[
                ['WINDOWS · MAC', 'Chrome or Edge → install icon in the address bar → Install.'],
                ['ANDROID', 'Chrome → ⋮ menu → Add to Home screen → Install. Or download the APK above.'],
                ['IPHONE · IPAD', 'Safari → Share → Add to Home Screen.'],
              ]}
            />
          </div>
        </DocSection>

        <DocSection id="extension" index="02" kicker="THE_EXTENSION" title="The RADAR extension (Chrome, computer)">
          <HudPanel label="INSTALL://EXTENSION" status={'v' + ext.version} tone="info" bodyClassName="px-inset py-6">
            <p className="mb-5 text-sm leading-relaxed text-dim">
              Optional. With it, ↯ HACK opens an application form already filled with your answers and resume.{' '}
              {SENDS_ITSELF} To send every form yourself, switch on REVIEW BEFORE SEND in the extension&apos;s popup.
            </p>
            <a
              href="/radar-extension.zip"
              download
              className="inline-block bg-phosphor px-6 py-3 font-mono text-xs font-bold tracking-label text-black transition-colors hover:bg-phosphor-hi"
            >
              ⤓ DOWNLOAD EXTENSION (.ZIP)
            </a>
            <p className="mt-4 text-sm leading-relaxed text-dim">
              Edge: the same zip, loaded at edge://extensions. Firefox 142 or later:{' '}
              <a href="/radar-extension-firefox.zip" download className="text-phosphor underline">
                the Firefox zip
              </a>
              , loaded at about:debugging → This Firefox → Load Temporary Add-on (it stays until Firefox restarts).
            </p>
          </HudPanel>
          <ul className="mt-8 grid grid-cols-3 border border-phosphor/15 font-mono text-label tracking-label">
            {[
              ['TIME', '~2 MIN'],
              ['HOW OFTEN', 'ONCE'],
              ['NEEDS', 'CHROME · PC/MAC'],
            ].map(([k, v]) => (
              <li key={k} className="border-r border-phosphor/15 px-4 py-3 last:border-r-0">
                <p className="text-dim">{k}</p>
                <p className="mt-1 text-sm font-bold text-phosphor">{v}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 font-mono text-sm text-dim">
            Not on phones. Follow the steps in order; each says what you should see.
          </p>

          <ol className="mt-8 grid gap-panel md:grid-cols-2">
            {STEPS.map(([title, body, see], i) => (
              <li
                key={title}
                className={
                  'group relative overflow-hidden border border-phosphor/15 bg-gradient-to-b from-phosphor/[0.04] to-black transition-colors hover:border-phosphor/45 ' +
                  (i === STEPS.length - 1 ? 'md:col-span-2' : '')
                }
              >
                <span className="pointer-events-none absolute right-3 top-2 select-none font-mono text-[96px] font-black leading-none text-transparent [-webkit-text-stroke:1px_rgb(var(--glow)/0.14)] transition-[-webkit-text-stroke] group-hover:[-webkit-text-stroke:1px_rgb(var(--glow)/0.35)]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="grid h-28 place-items-center border-b border-phosphor/10 bg-[radial-gradient(circle_at_50%_120%,rgb(var(--glow)/0.12),transparent_70%)] bg-black/60">
                  {VISUALS[i]}
                </div>
                <div className="relative p-5">
                  <p className="font-mono text-label tracking-label text-phosphor-mid">
                    {'STEP ' + String(i + 1).padStart(2, '0') + ' / ' + String(STEPS.length).padStart(2, '0')}
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold tracking-label text-white">{title}</p>
                  <p className="mt-2 text-pretty text-sm leading-relaxed text-ink-soft">{body}</p>
                  <p className="mt-3 inline-flex items-center gap-2 border border-phosphor/20 bg-phosphor/[0.06] px-2 py-1 font-mono text-label text-phosphor">
                    <span>✓</span>
                    {see}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {CARDS.map(([label, items, tone]) => (
              <HudPanel key={label} label={label} tone={tone} bodyClassName="px-inset py-5">
                <ul className="space-y-2.5">
                  {items.map((t) => (
                    <li key={t} className="flex gap-2.5 text-pretty text-sm leading-relaxed text-ink-soft">
                      <span className="mt-[0.55em] size-1 shrink-0 bg-phosphor/60" />
                      {t}
                    </li>
                  ))}
                </ul>
              </HudPanel>
            ))}
          </div>
        </DocSection>
      </DocLayout>
    </>
  );
}
