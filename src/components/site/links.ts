// Plain module (not 'use client') so server components like SiteFooter can read it too.
export const SITE_LINKS = [
  { href: '/briefing', label: 'BRIEFING' },
  { href: '/system', label: 'SYSTEM' },
  { href: '/protocol', label: 'PROTOCOL' },
  { href: '/architecture', label: 'ARCHITECTURE' },
  { href: '/install', label: 'INSTALL' },
];

export const ACCESS_LINKS = [
  { href: '/dashboard', label: 'DASHBOARD' },
  { href: '/settings', label: 'PREFERENCES' },
  { href: '/sign-in', label: 'LOG IN' },
  { href: '/sign-up', label: 'SIGN UP' },
];

export const LEGAL_LINKS = [
  { href: '/privacy', label: 'PRIVACY' },
  { href: '/terms', label: 'TERMS' },
];
