'use client';

// The dial beside the RADAR wordmark. The wordmark decrypts from noise on load and on hover, and stays put under
// prefers-reduced-motion.

import { useEffect, useState } from 'react';
import { RadarDial } from '@/components/brand/RadarDial';

const GLYPHS = '!<>-_\\/[]{}=+*^?#01ABCDEFXZ';

/** Text that resolves from random glyphs, left to right. Re-runs whenever `run` changes. */
function useDecrypt(text: string, run: number) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    const id = setInterval(() => {
      frame += 1;
      setOut(
        text
          .split('')
          .map((ch, i) => (frame > 3 + i * 2 ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
          .join(''),
      );
      if (frame > 3 + text.length * 2) clearInterval(id);
    }, 45);
    return () => clearInterval(id);
  }, [text, run]);
  return out;
}

const SIZES = {
  sm: { mark: 'h-8 w-8', text: 'text-[15px]', tag: 'text-[8px]' },
  md: { mark: 'h-9 w-9', text: 'text-[17px]', tag: 'text-[9px]' },
  lg: { mark: 'h-16 w-16', text: 'text-3xl', tag: 'text-[11px]' },
};

/** `tagline` adds the descriptor underneath (auth pages). */
export function RadarLogo({ size = 'md', tagline = false }: { size?: keyof typeof SIZES; tagline?: boolean }) {
  const [run, setRun] = useState(0);
  const word = useDecrypt('RADAR', run);
  const s = SIZES[size];
  return (
    <span className="group inline-flex items-center gap-3" onMouseEnter={() => setRun((n) => n + 1)}>
      <RadarDial className={'logo-mark shadow-[0_0_20px_rgb(var(--glow)/0.45)] ' + s.mark} />
      <span className="flex flex-col font-mono leading-none">
        <span className={s.text + ' font-extrabold tracking-[0.3em]'}>
          <span className="bg-[linear-gradient(90deg,var(--color-white),var(--color-phosphor-soft)_55%,var(--color-phosphor))] bg-clip-text text-transparent">
            {word}
          </span>
          <span className="caret-blink text-phosphor">_</span>
        </span>
        <span className="logo-underline mt-1.5 block h-px w-full" aria-hidden="true" />
        {tagline && (
          <span className={s.tag + ' mt-1.5 tracking-[0.32em] text-phosphor/60'}>JOB INTELLIGENCE ENGINE</span>
        )}
      </span>
    </span>
  );
}
