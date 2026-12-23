'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

export type Notice = { tone: 'ok' | 'info' | 'alert'; text: string; action?: { label: string; run: () => void } };

const TONE = {
  ok: { box: 'border-phosphor/60', tag: 'text-phosphor', label: 'OK' },
  info: { box: 'border-hud-cyan/60', tag: 'text-hud-cyan', label: 'SYS' },
  alert: { box: 'border-hud-red/70', tag: 'text-hud-red', label: 'ERR' },
};

/**
 * Bottom-right status toast. Success/info fade out on their own; errors stay until dismissed.
 * `raised` lifts it above a bottom bar (the settings save bar); `aboveNav` lifts it above the dashboard's bar, which
 * only a phone has.
 */
export function Toast({
  notice,
  onClose,
  raised = false,
  aboveNav = false,
}: {
  notice: Notice | null;
  onClose: () => void;
  raised?: boolean;
  aboveNav?: boolean;
}) {
  useEffect(() => {
    if (!notice || notice.tone === 'alert') return;
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [notice, onClose]);

  const tone = notice ? TONE[notice.tone] : TONE.ok;
  return (
    <AnimatePresence>
      {notice && (
        <motion.div
          key={notice.text}
          role={notice.tone === 'alert' ? 'alert' : 'status'}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          className={
            (raised
              ? 'bottom-36 sm:bottom-24 '
              : aboveNav
                ? 'bottom-5 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] '
                : 'bottom-5 ') +
            'fixed left-4 right-4 z-[60] border bg-black/95 px-4 py-3 font-mono text-xs shadow-[0_0_30px_rgba(0,0,0,0.6)] backdrop-blur sm:left-auto sm:max-w-sm ' +
            tone.box
          }
        >
          <div className="flex items-start gap-3">
            <span className={'shrink-0 font-bold tracking-label ' + tone.tag}>[{tone.label}]</span>
            <p className="flex-1 leading-relaxed text-ink">{notice.text}</p>
            <button
              onClick={onClose}
              aria-label="Dismiss"
              className="shrink-0 text-dim transition-colors hover:text-white"
            >
              ×
            </button>
          </div>
          {notice.action && (
            <button
              onClick={() => {
                notice.action?.run();
                onClose();
              }}
              className={'mt-2 ml-[3.25rem] font-bold tracking-label hover:underline ' + tone.tag}
            >
              {notice.action.label} →
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
