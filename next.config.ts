import type { NextConfig } from 'next';

// Lato for the tailored resume PDF (src/lib/resume/pdf.ts reads it at run time, so the file trace cannot see it).
const resumeFonts = ['./src/lib/resume/fonts/*.ttf'];

const nextConfig: NextConfig = {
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
    ];
  },
};

export default nextConfig;
