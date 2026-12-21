import type { NextConfig } from 'next';
import { execSync } from 'node:child_process';

// The commit this build is from, for /api/health (the server builds from its git checkout).
const version = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
})();

// Sent with every response. No script-src yet: Clerk and Next's inline scripts would need nonces first, so the policy
// covers framing, plugins and <base> only.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

// Lato for the tailored resume PDF (src/lib/resume/pdf.ts reads it at run time, so the file trace cannot see it).
const resumeFonts = ['./src/lib/resume/fonts/*.ttf'];

const nextConfig: NextConfig = {
  env: { RADAR_VERSION: version },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // pdf-parse and its canvas binding load files at runtime (the pdf.js worker, a native module): keep them as real
  // packages so Vercel's file trace ships them.
  serverExternalPackages: ['pdf-parse', '@napi-rs/canvas'],
  outputFileTracingIncludes: {
    '/api/overclock': resumeFonts,
    '/api/overclock/*/pdf': resumeFonts,
    '/api/cron/autopilot': resumeFonts,
  },
  // RADAR runs at radar-jobs.tech. The old Vercel deployment stays up only to send every visit there, with the same
  // path and query (308 keeps the method). The host condition leaves radar-jobs.tech and localhost alone.
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: '(?:.+\\.)?vercel\\.app' }],
        destination: 'https://radar-jobs.tech/:path*',
        permanent: true,
      },
      // Scout is called Recon now: old links and bookmarks to /scout (or anything under it) open /recon, query kept.
      { source: '/scout/:path*', destination: '/recon', permanent: true },
    ];
  },
};

export default nextConfig;
