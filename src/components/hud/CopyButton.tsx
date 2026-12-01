'use client';

import { useState } from 'react';

/** Copies `value` to the clipboard and confirms for a moment. */
export function CopyButton({ value, label = 'COPY' }: { value: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button
      type="button"
      disabled={!value}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState('done');
        } catch {
          setState('failed');
        }
        setTimeout(() => setState('idle'), 1500);
      }}
      className={
        'inline-flex shrink-0 items-center gap-1.5 border px-2.5 py-1 font-mono text-[10px] font-bold tracking-[0.2em] transition-all disabled:opacity-30 ' +
        (state === 'done'
          ? 'border-phosphor bg-phosphor text-black shadow-[0_0_14px_rgb(var(--glow)/0.5)]'
          : 'border-phosphor/30 text-phosphor hover:border-phosphor hover:bg-phosphor/10 hover:shadow-[0_0_12px_rgb(var(--glow)/0.3)]')
      }
    >
      <span aria-hidden>{state === 'done' ? '✓' : '⧉'}</span>
      {state === 'done' ? 'COPIED' : state === 'failed' ? 'COPY FAILED' : label}
    </button>
  );
}
