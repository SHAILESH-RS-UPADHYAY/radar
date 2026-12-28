// What stands at the right of a page's top bar, in the steel and glass of the dashboard's own two keys (head-keys.css).
import Link from 'next/link';
import './head-keys.css';

/** Back to the dashboard. `esc`: the page also goes back on Esc, and the key says so. */
export function BackKey({ esc = false }: { esc?: boolean }) {
  return (
    <Link
      href="/dashboard"
      aria-keyshortcuts={esc ? 'Escape' : undefined}
      title={esc ? 'Back to the dashboard (Esc)' : 'Back to the dashboard'}
      className={'key k1 k1-pref k1-back' + (esc ? '' : ' no-esc')}
    >
      <span className="cap" aria-hidden>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square">
          <path d="M14 8H3M7.5 3.5 3 8l4.5 4.5" />
        </svg>
      </span>
      <span>DASHBOARD</span>
      {esc && (
        <kbd className="esc" aria-hidden>
          ESC
        </kbd>
      )}
    </Link>
  );
}

const SAYS = { saved: 'ALL CHANGES SAVED', busy: 'SAVING', failed: 'SAVE FAILED' };

/** Whether the page's changes are saved. */
export function SaveLamp({ state }: { state: keyof typeof SAYS }) {
  return (
    <span className="k1-save" data-state={state} role="status">
      <span className="lamp" key={state} aria-hidden>
        {state === 'busy' ? (
          <i className="ring" />
        ) : (
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square">
            {state === 'saved' ? (
              <path className="tick" pathLength="1" d="m3 8.5 3.5 3.5L13 4.5" />
            ) : (
              <path d="m4 4 8 8m0-8-8 8" />
            )}
          </svg>
        )}
      </span>
      {SAYS[state]}
    </span>
  );
}
