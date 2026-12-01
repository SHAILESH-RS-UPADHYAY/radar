import type { Metadata } from 'next';
import { DocLayout, DocSection, PageHero, Points } from '@/components/site/Doc';
import { HudPanel } from '@/components/hud/Hud';
import { InstallButton } from '@/components/site/InstallButton';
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

const CARDS: [string, string[], 'ok' | 'info' | 'warn'][] = [
  [
    'HOW://TO_USE',
    [
      'Press ↯ HACK on a job: the form opens in a new tab, already filled.',
      'Read it, fix anything, and press Submit yourself.',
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
          <HudPanel label="INSTALL://APP" tone="ok" bodyClassName="p-6">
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
                className="inline-block border border-phosphor/50 px-6 py-3 font-mono text-xs font-bold tracking-[0.25em] text-phosphor transition-colors hover:bg-phosphor/10"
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
          <HudPanel label="INSTALL://EXTENSION" status={'v' + ext.version} tone="info" bodyClassName="p-6">
            <p className="mb-5 text-sm leading-relaxed text-dim">
              Optional. With it, ↯ HACK opens an application form already filled with your answers and resume. You check
              everything and press Submit yourself; RADAR never submits for you.
            </p>
            <a
              href="/radar-extension.zip"
              download
              className="inline-block bg-phosphor px-6 py-3 font-mono text-xs font-bold tracking-[0.25em] text-black transition-colors hover:bg-phosphor-hi"
            >
              ⤓ DOWNLOAD EXTENSION (.ZIP)
            </a>
          </HudPanel>
          <ul className="mt-8 grid grid-cols-3 border border-phosphor/15 font-mono text-[10px] tracking-[0.2em]">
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
          <p className="mt-3 font-mono text-[11px] text-dim">
            Not on phones. Follow the steps in order; each says what you should see.
          </p>

          <ol className="relative mt-8 space-y-3 before:absolute before:bottom-6 before:left-[19px] before:top-6 before:w-px before:bg-phosphor/20">
            {STEPS.map(([title, body, see], i) => (
              <li key={title} className="relative flex gap-4">
                <span className="z-10 grid size-10 shrink-0 place-items-center border border-phosphor/50 bg-black font-mono text-sm font-bold text-phosphor shadow-[0_0_12px_rgb(var(--glow)/0.25)]">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 border border-phosphor/15 bg-black/40 px-4 py-3">
                  <p className="font-mono text-xs font-bold tracking-[0.25em] text-white">{title}</p>
                  <p className="mt-1.5 text-pretty text-sm leading-relaxed text-ink/80">{body}</p>
                  <p className="mt-2 flex gap-2 font-mono text-[11px] text-phosphor/80">
                    <span className="text-phosphor">✓</span>
                    {see}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {CARDS.map(([label, items, tone]) => (
              <HudPanel key={label} label={label} tone={tone} bodyClassName="p-5">
                <ul className="space-y-2.5">
                  {items.map((t) => (
                    <li key={t} className="flex gap-2.5 text-pretty text-sm leading-relaxed text-ink/80">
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
