'use client';

import { needsLogin } from '@/lib/apply/lane';
import { SENDS_ITSELF } from '@/lib/site';
import { motion } from 'framer-motion';
import { Brackets } from '@/components/hud/Hud';
import { BriefingButton, JobFacts, JobTitle, openOnClick, ScoreMeter, SkillChips } from './SkillChips';
import { postedTag, type MatchAction, type MatchedJob } from './types';

export function DiscoveryCard({
  match,
  onAction,
  onOpen,
  onInfiltrate,
  onHack,
  hackNote,
  onLane,
  more,
}: {
  match: MatchedJob;
  onAction: (id: string, action: MatchAction) => void;
  /** Opens the JD terminal for this match. */
  onOpen?: (id: string) => void;
  /** INFILTRATE: the step-by-step run (tailored resume, the form's answers, then the form). */
  onInfiltrate: (id: string) => void;
  /** ↯ HACK (with the RADAR extension): one click, the form opens filled and sends itself after 60 s. */
  onHack?: (id: string) => void;
  /** Why ↯ HACK opened no tab for this job, shown under the button. */
  hackNote?: string;
  /** Moves a MAYBE job to the main feed, and one you moved there back to MAYBE. */
  onLane?: (id: string, lane: 'main' | 'maybe') => void;
  /** This company's other roles that Discovery holds back (PER_COMPANY), and how to list them all. */
  more?: { count: number; onShow: () => void };
}) {
  const { job } = match;
  const open = onOpen ? () => onOpen(match.id) : undefined;

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -80 }}
      transition={{ duration: 0.2 }}
      onClick={openOnClick(open)}
      className={
        'group relative border border-phosphor/15 bg-black/70 p-5 transition-colors hover:border-phosphor/45 sm:p-6' +
        (open ? ' cursor-pointer' : '')
      }
    >
      <Brackets className="border-phosphor opacity-0 transition-opacity group-hover:opacity-100" />
      {/* card-row, card-main, card-late, card-act: on a phone the score and the buttons come before the skills. */}
      <div className="card-row flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="card-main min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-center gap-2 font-mono text-label tracking-label">
            <span className="border border-phosphor/40 bg-phosphor/10 px-2 py-1 font-bold text-phosphor">
              {job.company.name.toUpperCase()}
            </span>
            {job.work_type && (
              <span
                className={
                  'border px-2 py-1 ' +
                  (job.work_type === 'remote' ? 'border-hud-cyan/40 text-hud-cyan' : 'border-phosphor/15 text-dim')
                }
              >
                {job.work_type.toUpperCase()}
              </span>
            )}
            {job.offer && (
              <span
                data-testid="offer-badge"
                className="border border-hud-cyan/50 px-2 py-1 text-hud-cyan"
                title="The posting offers this to people moving from abroad"
              >
                {job.offer === 'visa' ? 'VISA SPONSOR' : 'RELOCATION'}
              </span>
            )}
            {postedTag(match) === 'NEW' && job.is_active && (
              <span className="border border-hud-amber/50 px-2 py-1 text-hud-amber">NEW · APPLY EARLY</span>
            )}
          </div>
          <JobTitle
            title={job.title}
            onOpen={open}
            login={needsLogin(job)}
            className="text-lg font-bold leading-snug text-white sm:text-xl"
          />
          <JobFacts job={job} untold={match.exp_unstated} />
          {(match.maybe || match.back) && (
            <p data-testid="maybe-reason" className="mt-2 font-mono text-label text-hud-amber">
              {match.maybe ? 'MAYBE' : 'FROM MAYBE'} · {match.maybe || match.back}
            </p>
          )}
          <div className="card-late">
            <SkillChips matching={match.matching_skills} missing={match.missing_skills} />
            <p className="mt-4 text-sm leading-relaxed text-dim">
              <span className="text-phosphor">&gt; </span>
              {match.reasoning}
            </p>
            {open && <BriefingButton onOpen={open} />}
          </div>
        </div>

        <div className="card-act flex w-full flex-col gap-2 sm:w-44">
          <ScoreMeter score={match.score} />
          {/* With the extension: ↯ HACK. Without it the real posting comes first, INFILTRATE (step by step) under it. */}
          {onHack ? (
            <button
              type="button"
              onClick={() => onHack(match.id)}
              title={'One click: the form opens filled with your answers and resume. ' + SENDS_ITSELF}
              className="mt-2 bg-phosphor py-2 text-center font-mono text-label font-bold tracking-label text-black transition-colors hover:bg-phosphor-hi max-sm:py-3"
            >
              ↯ HACK
            </button>
          ) : (
            <>
              <a
                href={job.apply_url}
                target="_blank"
                rel="noreferrer"
                title="Opens the employer's own posting in a new tab"
                className="mt-2 bg-phosphor py-2 text-center font-mono text-label font-bold tracking-label text-black transition-colors hover:bg-phosphor-hi max-sm:py-3"
              >
                VIEW JOB ↗
              </a>
              <button
                type="button"
                onClick={() => onInfiltrate(match.id)}
                title="Step by step: the tailored resume, every answer of the form to review, then the form"
                className="border border-phosphor/40 py-2 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10 max-sm:py-3"
              >
                INFILTRATE ▸
              </button>
            </>
          )}
          {hackNote && (
            <p role="alert" className="font-mono text-label leading-snug text-hud-red">
              {hackNote}
            </p>
          )}
          {!onHack && (
            <a
              href="/install#extension"
              target="_blank"
              rel="noreferrer"
              title="A free Chrome extension: one click opens the form already filled. Two-minute setup, shown step by step."
              className="min-h-6 py-1 text-center font-mono text-label tracking-label text-dim transition-colors hover:text-phosphor max-sm:py-3"
            >
              ↯ GET ONE-CLICK HACK
            </a>
          )}
          <button
            onClick={() => onAction(match.id, 'SAVE')}
            className="border border-phosphor/40 py-2 font-mono text-label font-bold tracking-label text-phosphor transition-colors hover:bg-phosphor/10 max-sm:py-3"
          >
            + TO VAULT
          </button>
          {onLane && (match.maybe || match.back) && (
            <button
              type="button"
              onClick={() => onLane(match.id, match.maybe ? 'main' : 'maybe')}
              title={match.maybe ? 'List this job with your main matches' : 'Put this job back under MAYBE'}
              className="border border-hud-amber/40 py-2 font-mono text-label font-bold tracking-label text-hud-amber transition-colors hover:bg-hud-amber/10 max-sm:py-3"
            >
              {match.maybe ? 'BRING TO DISCOVERY' : 'BACK TO MAYBE'}
            </button>
          )}
          {/* On a phone these two sit side by side as framed buttons; from sm up they stay plain text in the column. */}
          <div className="grid grid-cols-2 gap-2 sm:contents">
            <button
              onClick={() => onAction(match.id, 'DISMISS')}
              className="min-h-6 py-1 font-mono text-label tracking-label text-dim transition-colors hover:text-hud-red max-sm:border max-sm:border-phosphor/15 max-sm:py-3"
            >
              NOT FOR ME
            </button>
            <button
              onClick={() => onAction(match.id, 'MARK_APPLIED')}
              title="You applied to this outside RADAR: log it in C2 · OPS (it counts toward the company's two)"
              className="min-h-6 py-1 font-mono text-label tracking-label text-dim transition-colors hover:text-phosphor max-sm:border max-sm:border-phosphor/15 max-sm:py-3"
            >
              ✓ MARK APPLIED
            </button>
          </div>
        </div>
      </div>
      {more && (
        <button
          type="button"
          onClick={more.onShow}
          className="mt-4 w-full border-t border-phosphor/10 pt-3 text-left font-mono text-label tracking-label text-phosphor-mid transition-colors hover:text-phosphor"
        >
          +{more.count} MORE FROM {job.company.name.toUpperCase()}
        </button>
      )}
    </motion.article>
  );
}
