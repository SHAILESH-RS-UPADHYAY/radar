'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Modal } from '@/components/hud/Modal';
import { KEY_EVENT, PROVIDERS, type KeyCode } from '@/lib/ai/providers';

const button =
  'flex min-h-11 items-center justify-center border px-4 py-2 text-center font-mono text-label font-bold tracking-label transition-colors ';

/** What every AI action shows when the account's own keys cannot run it. */
export function AddKeyPanel({ code, text, onLeave }: { code: KeyCode; text?: string; onLeave?: () => void }) {
  const none = code === 'no_key';
  return (
    <section aria-label="AI key" className="border border-hud-amber/40 bg-black/40 p-4 sm:p-5">
      <h2 className="text-base font-semibold text-white">
        {none ? 'Add your free key to use this' : 'Your AI key could not do this'}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-dim">
        {none
          ? "RADAR's AI runs on a key of your own. Groq and Google Gemini give you one for free. With a Gemini key RADAR can also compare what your resume and a job mean."
          : text || 'Try again later, or add another key.'}
      </p>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {(['gemini', 'groq'] as const).map((p) => (
          <a
            key={p}
            href={PROVIDERS[p].keyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={button + 'border-phosphor/50 text-phosphor hover:bg-phosphor/10'}
          >
            GET A {p.toUpperCase()} KEY ↗
          </a>
        ))}
        <Link
          href="/settings#ai-keys"
          onClick={onLeave}
          className={button + 'border-phosphor bg-phosphor text-black hover:bg-phosphor-hi'}
        >
          OPEN AI KEYS
        </Link>
      </div>
    </section>
  );
}

/** The same panel over any page: useApi announces an answer that names the account's keys as the reason. */
export function AddKeyDialog() {
  const [why, setWhy] = useState<{ code: KeyCode; text?: string } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = (e: Event) => {
      setWhy((e as CustomEvent).detail);
      setOpen(true);
    };
    window.addEventListener(KEY_EVENT, show);
    return () => window.removeEventListener(KEY_EVENT, show);
  }, []);
  const close = () => setOpen(false);
  return (
    <Modal open={open} onClose={close} label="AI://KEY">
      {why && <AddKeyPanel {...why} onLeave={close} />}
    </Modal>
  );
}
