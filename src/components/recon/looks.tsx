// What a look of Recon's inbox changes in the page itself: its words and its drawings. Everything else about a look
// (colours, type, shapes, motion) is in recon.css, and every feature is in ReconInbox.tsx, once for all looks.
import type { ReactNode } from 'react';

export type ReconLook = 'night';

export interface Counts {
  waiting: number;
  later: number;
  tailored: number;
}

export interface Look {
  name: string;
  eyebrow: (lastRun: string | null) => string;
  line: (n: Counts | null, lastRun: string | null) => string;
  /** The three answers, as their buttons say them, and what follows the J and K keys. */
  yes: string;
  later: string;
  no: string;
  move: string;
  have: string;
  missing: string;
  /** Said before what the job is. */
  gist: string;
  empty: string;
  emblem?: ReactNode;
}

const Radar = (
  <svg className="rc-radar" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
    <circle cx="32" cy="32" r="30.5" />
    <circle cx="32" cy="32" r="20" />
    <circle cx="32" cy="32" r="9.5" />
    <path className="rc-cross" d="M32 1.5v61M1.5 32h61" />
    <g className="rc-sweep">
      <path className="rc-wedge" d="M32 32V1.5A30.5 30.5 0 0 0 5.6 16.8z" />
      <path d="M32 32V1.5" />
    </g>
    <circle className="rc-blip" cx="45" cy="21" r="3" />
  </svg>
);

export const LOOKS: Record<ReconLook, Look> = {
  night: {
    name: 'Night Ops',
    eyebrow: (lastRun) => 'RECON // ' + (lastRun ? 'LAST RUN ' + lastRun : 'NO RUN YET'),
    line: () => 'Jobs your saved searches found, waiting for your yes or no.',
    yes: 'LOCK ON · TAILOR',
    later: 'LATER',
    no: 'DROP',
    move: 'move',
    have: 'SKILLS YOU HAVE',
    missing: 'MISSING',
    gist: 'In short:',
    empty: 'Nothing on the scope. The next run brings new jobs here.',
    emblem: Radar,
  },
};
