// What a look of Recon's inbox changes in the page itself: its words and its drawings. Everything else about a look
// (colours, type, shapes, motion) is in recon.css, and every feature is in ReconInbox.tsx, once for all looks.
import type { ReactNode } from 'react';
import type { ReconLook } from '@/lib/scout/look';

export interface Counts {
  waiting: number;
  later: number;
  /** Null: not known. */
  tailored: number | null;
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
  /** Drawn in the header. */
  emblem?: ReactNode;
  /** A number for each job, on its row and over its panel. */
  file?: (no: number) => string;
  /** The line over the selected job. */
  subject?: (file: string, years: string) => ReactNode;
  /** Drawn on the job's panel; it gets the name of the search that found the job. */
  cover?: (search: string) => ReactNode;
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

const PaperClip = (
  <svg className="rc-clip" viewBox="0 0 24 62" width="24" height="62" aria-hidden="true">
    <path d="M18.5 17v30a6.5 6.5 0 0 1-13 0V12a4.5 4.5 0 0 1 9 0v31a2.2 2.2 0 0 1-4.4 0V18" />
  </svg>
);

const some = (n: number, what: string) => `${n || 'No'} ${what}${n === 1 ? '' : 's'}`;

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
    empty: 'Nothing on the scope. New jobs show up here after a run.',
    emblem: Radar,
  },
  dossier: {
    name: 'Classified Dossier',
    eyebrow: () => 'TOP SECRET · EYES ONLY',
    line: (n, lastRun) =>
      (n
        ? `${some(n.waiting, 'new file')} on your desk. ${n.later || 'None'} parked. ` +
          (n.tailored === null ? '' : `${n.tailored || 'None'} dressed up for the interview. `)
        : 'Fetching your files. ') + (lastRun ? `Last run ${lastRun}.` : 'No run yet.'),
    yes: 'Accept mission',
    later: 'Park it',
    no: 'Shred',
    move: 'to flip files',
    have: 'AGENT ALREADY TRAINED IN',
    missing: 'GAPS IN THE COVER STORY',
    gist: 'Intel says:',
    empty: 'Your desk is clear, agent. New files land here after a run.',
    file: (no) => '#' + String(no).padStart(3, '0'),
    subject: (file, years) => (
      <>
        SUBJECT FILE {file} · CLEARANCE LEVEL: <span className="whitespace-nowrap">{years}</span>
      </>
    ),
    cover: (search) => (
      <>
        <span className="rc-tab" aria-hidden="true">
          {search}
        </span>
        {PaperClip}
      </>
    ),
  },
};
