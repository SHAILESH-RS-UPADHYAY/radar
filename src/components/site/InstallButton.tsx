'use client';

import { useEffect, useState } from 'react';
import { RadarDial } from '@/components/brand/RadarDial';

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Chrome/Edge/Android's own install prompt, when the browser offers one; otherwise it says how to install. */
export function InstallButton() {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [state, setState] = useState<'idle' | 'installed' | 'ios'>('idle');

  useEffect(() => {
    // Read once the page is in the browser (the server cannot know); deferred so it is not a render-time update.
    const sniff = setTimeout(() => {
      if (matchMedia('(display-mode: standalone)').matches) setState('installed');
      else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) setState('ios');
    }, 0);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as Prompt);
    };
    const onDone = () => setState('installed');
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onDone);
    return () => {
      clearTimeout(sniff);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onDone);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-5">
      {/* The icon as it lands on a home screen, except that this one turns. */}
      <span className="grid size-[76px] shrink-0 place-items-center rounded-[20px] border border-phosphor/25 bg-[#000401] shadow-[0_14px_34px_rgb(0_0_0/0.55),0_0_34px_rgb(var(--glow)/0.16)]">
        <RadarDial className="size-[58px]" />
      </span>
      <p className="font-mono">
        <span className="block text-base font-bold tracking-[0.25em] text-white">RADAR</span>
        <span className="mt-1 block text-[11px] text-dim">radar-jobs.tech</span>
      </p>
      <div className="min-w-0 flex-1 basis-60 border-phosphor/15 sm:ml-1 sm:border-l sm:py-1 sm:pl-6">
        {state === 'installed' ? (
          <p className="font-mono text-xs font-bold tracking-[0.2em] text-phosphor">
            ● RADAR IS INSTALLED ON THIS DEVICE
          </p>
        ) : state === 'ios' ? (
          <p className="text-sm leading-relaxed text-dim">
            On iPhone or iPad: open this page in Safari, tap <b className="text-ink">Share</b>, then{' '}
            <b className="text-ink">Add to Home Screen</b>.
          </p>
        ) : prompt ? (
          <button
            onClick={async () => {
              await prompt.prompt();
              if ((await prompt.userChoice).outcome === 'accepted') setState('installed');
              setPrompt(null);
            }}
            className="w-full bg-phosphor px-6 py-3 font-mono text-xs font-bold tracking-[0.25em] whitespace-nowrap text-black transition-colors hover:bg-phosphor-hi sm:w-auto"
          >
            ⤓ INSTALL RADAR
          </button>
        ) : (
          <p className="text-sm leading-relaxed text-dim">
            In Chrome or Edge, use the install icon at the right end of the address bar, or the menu →{' '}
            <b className="text-ink">Install RADAR</b>. On Android: menu → <b className="text-ink">Add to Home screen</b>
            .
          </p>
        )}
      </div>
    </div>
  );
}

/** Registers the offline-page service worker. Rendered once, from the root layout. */
export function ServiceWorker() {
  useEffect(() => {
    if ('serviceWorker' in navigator && location.protocol === 'https:')
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  }, []);
  return null;
}
