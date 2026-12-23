// The icons of the dashboard's bars, all in one stroke. The paths are Lucide's (ISC licence, lucide.dev); the bolt is
// Feather's (MIT). They are drawn with square caps and mitred joins, so they sit with RADAR's square corners.

const PATHS = {
  radar:
    'M19.07 4.93A10 10 0 0 0 6.99 3.34M4 6h.01M2.29 9.62a10 10 0 1 0 19.02-1.27M16.24 7.76a6 6 0 1 0-8.01 8.91M12 18h.01M17.99 11.66a6 6 0 0 1-2.22 5.01M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13.41 10.59l5.66-5.66',
  vault:
    'M3 3h18v18H3zM8.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M12 12h.01M7.9 7.9l1.6 1.6M16.1 7.9l-1.6 1.6M7.9 16.1l1.6-1.6M16.1 16.1l-1.6-1.6',
  bolt: 'M13 2 3 14h9l-1 8 10-12h-9z',
  checks: 'M13 5h8M13 12h8M13 19h8M3 17l2 2 4-4M3 7l2 2 4-4',
  chevrons: 'm17 11-5-5-5 5M17 18l-5-5-5 5',
  binoculars:
    'M10 10h4M19 7V4a1 1 0 0 0-1-1h-2a1 1 0 0 0-1 1v3M20 21a2 2 0 0 0 2-2v-3.851c0-1.39-2-2.962-2-4.829V8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v11a2 2 0 0 0 2 2zM22 16H2M4 21a2 2 0 0 1-2-2v-3.851c0-1.39 2-2.962 2-4.829V8a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v11a2 2 0 0 1-2 2zM9 7V4a1 1 0 0 0-1-1H6a1 1 0 0 0-1 1v3',
  crosshair: 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0M22 12h-5M7 12H2M12 7V2M12 22v-5M12 12h.01',
  menu: 'M4 5h16M4 12h16M4 19h16',
  cog: 'M11 10.27 7 3.34M11 13.73l-4 6.93M12 22v-2M12 2v2M14 12h8M17 20.66l-1-1.73M17 3.34l-1 1.73M2 12h2M20.66 17l-1.73-1M20.66 7l-1.73 1M3.34 17l1.73-1M3.34 7l1.73 1M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0',
  chevron: 'm9 18 6-6-6-6',
} as const;

export type NavIconName = keyof typeof PATHS;

/** Decorative: the control it sits in carries the name. */
export function NavIcon({ name, className = 'h-5 w-5' }: { name: NavIconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="square"
      strokeLinejoin="miter"
      // Corners sharper than 60 degrees (the bolt's tips) are cut flat, so no spike leaves the icon's box.
      strokeMiterlimit="2"
      aria-hidden="true"
      className={'shrink-0 ' + className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
