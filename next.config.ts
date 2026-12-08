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
};

export default nextConfig;
