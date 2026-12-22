'use client';

// CONFIG://RECON LOOK, in Preferences: how Recon's inbox looks. Each tile is a tiny drawing of the page in that look's
// own colours. /recon has the same choice in its top corner.
import { useState, type CSSProperties } from 'react';
import { HudPanel } from '@/components/hud/Hud';
import { RECON_LOOKS, type ReconLook, type SavedLook } from '@/lib/scout/look';
import { LOOKS } from './looks';
import { useReconLook } from './use-recon-look';

const TILE: Record<
  ReconLook,
  { line: string; page: string; row: string; on: string; panel: string; ink: string; mark: CSSProperties }
> = {
  night: {
    line: 'Green on black, a turning radar, the match as a ring.',
    page: '#060b09',
    row: '#1f3a2c',
    on: '#2bff88',
    panel: '#0a1410',
    ink: '#8fc4a6',
    mark: { width: 26, height: 26, borderRadius: '50%', border: '4px solid #2bff88' },
  },
  dossier: {
    line: 'A paper file on a desk, the match as a red stamp.',
    page: '#2b2620',
    row: '#d9cbaa',
    on: '#f3ead7',
    panel: '#f3ead7',
    ink: '#5e5240',
    mark: { width: 34, height: 18, border: '3px solid #b3261e', transform: 'rotate(-14deg)' },
  },
};

export function ReconLookPicker({ saved }: { saved: SavedLook }) {
  const { look, choose } = useReconLook(saved);
  const [failed, setFailed] = useState(false);
  return (
    <HudPanel
      id="recon-look"
      label="CONFIG://RECON LOOK"
      status={LOOKS[look ?? 'night'].name.toUpperCase()}
      tone="info"
      className="min-w-0 scroll-mt-24 xl:col-span-2"
    >
      <p className="-mt-1 mb-5 text-sm leading-relaxed text-dim">
        Pick how your Recon inbox looks. The jobs and the keys stay the same.{' '}
        {saved.ready ? 'It is saved with your account.' : 'For now it is kept in this browser.'}
      </p>
      <div role="radiogroup" aria-label="Recon look" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {RECON_LOOKS.map((id) => {
          const t = TILE[id];
          const on = id === look;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={async () => setFailed(!(await choose(id)))}
              className={
                'border p-2 text-left transition-colors ' +
                (on ? 'border-phosphor bg-phosphor/10' : 'border-phosphor/20 hover:border-phosphor/60')
              }
            >
              {/* Fixed colours on purpose: the drawing must not follow the site's look. */}
              <span
                aria-hidden="true"
                className="radar-native flex h-24 gap-2 overflow-hidden p-3"
                style={{ background: t.page, borderRadius: 6 }}
              >
                <span className="flex w-1/3 flex-col gap-1.5">
                  {[t.on, t.row, t.row].map((c, i) => (
                    <span key={i} className="block flex-1" style={{ background: c, borderRadius: 3 }} />
                  ))}
                </span>
                <span
                  className="flex flex-1 justify-between gap-2 p-2"
                  style={{ background: t.panel, borderRadius: 4 }}
                >
                  <span className="flex-1 space-y-1.5">
                    {['80%', '55%', '65%'].map((w, i) => (
                      <span key={i} className="block h-1.5" style={{ width: w, background: t.ink, borderRadius: 2 }} />
                    ))}
                  </span>
                  <span className="mt-1 block shrink-0" style={t.mark} />
                </span>
              </span>
              <span className="mt-2 block font-mono text-[11px] font-bold tracking-[0.18em] text-phosphor">
                {on ? '● ' : ''}
                {LOOKS[id].name.toUpperCase()}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-dim">{t.line}</span>
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-3 text-xs text-hud-red empty:hidden">
        {failed && 'Could not save the look. It lasts until you reload the page.'}
      </p>
    </HudPanel>
  );
}
