'use client';

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { AnimatePresence, motion, MotionConfig, useIsPresent } from 'framer-motion';
import { HudPanel } from '@/components/hud/Hud';
import type { Notice } from '@/components/hud/Toast';
import { useApi } from '@/lib/hooks/use-api';

interface Question {
  key: string;
  hash: string;
  question: string;
  type: string;
  options: string[] | null;
  required: boolean;
  asked: number;
  companies: string[];
}

const BOX =
  'min-h-10 w-full min-w-0 border border-phosphor/25 bg-black/60 px-3 py-2 font-mono text-xs text-phosphor placeholder:text-phosphor/30 focus:border-phosphor focus:outline-none';
const INPUT: Record<string, string> = { tel: 'tel', url: 'url', email: 'email' };
const EASE = { duration: 0.22, ease: 'easeOut' } as const;

/** "ACME, BOREALIS +2": who asked, three names at most. */
const askedBy = (companies: string[]) =>
  companies.slice(0, 3).join(', ') + (companies.length > 3 ? ` +${companies.length - 3}` : '');

function Row({
  q,
  onSave,
  onDrop,
}: {
  q: Question;
  onSave: (answer: string) => Promise<boolean>;
  onDrop: () => Promise<void>;
}) {
  const id = useId();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  // A row leaves the list while it is still busy only when its answer was saved.
  const saved = !useIsPresent() && busy;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!answer.trim() || busy) return;
    setBusy(true);
    // A saved row leaves the list; one that failed takes another try.
    if (!(await onSave(answer.trim()))) setBusy(false);
  };
  const field = { id, value: answer, disabled: busy, className: BOX };
  return (
    <motion.li
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      // A saved row shows SAVED for a moment before it folds away. A dropped one goes at once.
      exit={{ opacity: 0, height: 0, transition: { ...EASE, delay: busy ? 0.45 : 0 } }}
      className="overflow-hidden"
    >
      <form onSubmit={save} aria-label={q.question} className="px-3 py-3">
        <label htmlFor={id} className="block text-sm leading-snug text-white/85 [overflow-wrap:anywhere]">
          {q.question}
        </label>
        <p className="mt-1 font-mono text-[9px] tracking-[0.2em] text-dim [overflow-wrap:anywhere]">
          ASKED ON {q.asked} {q.asked === 1 ? 'FORM' : 'FORMS'}
          {q.companies.length > 0 && <> · {askedBy(q.companies).toUpperCase()}</>}
          {q.required && (
            <>
              {' '}
              <span className="whitespace-nowrap text-hud-amber">· REQUIRED</span>
            </>
          )}
        </p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start">
          {q.options ? (
            <select {...field} onChange={(e) => setAnswer(e.target.value)}>
              <option value="">Choose your answer</option>
              {q.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : q.type === 'textarea' ? (
            <textarea
              {...field}
              rows={3}
              maxLength={2000}
              placeholder="Your answer, in your own words"
              onChange={(e) => setAnswer(e.target.value)}
            />
          ) : (
            <input
              {...field}
              type={INPUT[q.type] || 'text'}
              maxLength={2000}
              placeholder="Your answer"
              onChange={(e) => setAnswer(e.target.value)}
            />
          )}
          <div className="flex shrink-0 gap-2">
            <button
              type="submit"
              disabled={!answer.trim() || busy}
              className={
                'min-h-10 flex-1 border px-4 font-mono text-[10px] font-bold tracking-[0.2em] transition-colors ' +
                (saved
                  ? 'border-phosphor bg-phosphor text-black'
                  : 'border-phosphor/60 text-phosphor hover:bg-phosphor hover:text-black disabled:cursor-not-allowed disabled:border-phosphor/20 disabled:text-phosphor/35 disabled:hover:bg-transparent')
              }
            >
              {saved ? 'SAVED' : busy ? 'SAVING' : 'SAVE'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onDrop}
              title="Takes it off this list. It comes back when another form asks it."
              className="min-h-10 border border-phosphor/15 px-3 font-mono text-[10px] tracking-[0.2em] text-dim transition-colors hover:border-hud-red/60 hover:text-hud-red"
            >
              DROP
            </button>
          </div>
        </div>
      </form>
    </motion.li>
  );
}

/** CONFIG://16: form questions RADAR left to you, most asked first. One answer covers every later form. */
export function OpenQuestions({ onNotice, onSaved }: { onNotice: (n: Notice) => void; onSaved?: () => void }) {
  const api = useApi();
  const [state, setState] = useState<{ available: boolean; questions?: Question[] } | null>(null);
  const load = useCallback(async () => {
    const r = await api('/api/settings/questions').catch(() => null);
    if (r?.ok) setState(await r.json());
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load from the API
    void load();
  }, [load]);
  const shown = !!state?.available;
  useEffect(() => {
    // A link straight here (/settings#open-questions) opens the page before this panel is drawn.
    if (shown && location.hash === '#open-questions') document.getElementById('open-questions')?.scrollIntoView();
  }, [shown]);
  if (!state?.available) return null;

  const questions = state.questions || [];
  const without = (q: Question) =>
    setState((s) => s && { ...s, questions: (s.questions || []).filter((x) => x.key !== q.key || x.hash !== q.hash) });
  const save = async (q: Question, answer: string) => {
    const r = await api('/api/settings/learn', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        question: q.question,
        answer,
        type: q.type,
        options: q.options ?? undefined,
        hash: q.hash,
      }),
    }).catch(() => null);
    const body = r?.ok ? await r.json().catch(() => null) : null;
    if (typeof body?.learned !== 'number') {
      onNotice({ tone: 'alert', text: 'Could not save it. Try again.' });
      return false;
    }
    without(q);
    onNotice({ tone: 'ok', text: 'Saved. Later forms that ask this get your answer.' });
    onSaved?.();
    return true;
  };
  const drop = async (q: Question) => {
    const r = await api(`/api/settings/questions?key=${encodeURIComponent(q.key)}&hash=${q.hash}`, {
      method: 'DELETE',
    }).catch(() => null);
    if (r?.ok) without(q);
    onNotice(r?.ok ? { tone: 'ok', text: 'Dropped.' } : { tone: 'alert', text: 'Could not drop it. Try again.' });
  };

  return (
    <HudPanel
      id="open-questions"
      label="CONFIG://16 · OPEN QUESTIONS"
      status={`${questions.length} WAITING`}
      tone={questions.length ? 'warn' : 'ok'}
      className="scroll-mt-24"
    >
      <p className="-mt-1 mb-4 text-sm leading-relaxed text-dim">
        Questions a form asked that RADAR could not answer. The ones asked on most forms come first. Answer one here and
        RADAR fills it in on every later form that asks it. Consents, declarations, pay and questions about one company
        never show up here.
      </p>
      <MotionConfig reducedMotion="user" transition={EASE}>
        <ul className="custom-scrollbar max-h-[560px] divide-y divide-phosphor/10 overflow-y-auto border border-phosphor/15">
          {!questions.length && (
            <li className="px-3 py-3 text-xs text-dim">
              Nothing is waiting. The list fills by itself when RADAR prepares a form.
            </li>
          )}
          <AnimatePresence initial={false}>
            {questions.map((q) => (
              <Row key={q.key + '|' + q.hash} q={q} onSave={(a) => save(q, a)} onDrop={() => drop(q)} />
            ))}
          </AnimatePresence>
        </ul>
      </MotionConfig>
    </HudPanel>
  );
}
