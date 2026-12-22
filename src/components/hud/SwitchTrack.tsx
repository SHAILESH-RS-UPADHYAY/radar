/** The picture of an on/off switch. The role="switch" button around it carries the name and the state. */
export function SwitchTrack({ on }: { on: boolean }) {
  return (
    <span
      className={
        'relative block h-6 w-11 shrink-0 border transition-colors ' +
        (on ? 'border-phosphor bg-phosphor/20' : 'border-phosphor/25')
      }
    >
      <span
        className={
          'absolute top-0.5 h-4 w-4 rounded-[var(--look-radius,0px)] transition-all ' +
          (on ? 'left-[22px] bg-phosphor shadow-[0_0_8px_var(--color-phosphor)]' : 'left-0.5 bg-dim')
        }
      />
    </span>
  );
}
