// The settings RADAR is built and started with for e2e/site: the Clerk and the database of backend.mjs, no real key.
// They win over .env.local, which can point at the live database.
export const PORT = 3117;
export const BACKEND_PORT = 3118;
export const SITE_ENV = {
  // A live-style key: with a test one, Clerk sends every first page load through its own server.
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_' + Buffer.from('clerk.radar.test$').toString('base64'),
  CLERK_SECRET_KEY: 'sk_live_e2e',
  CLERK_API_URL: `http://127.0.0.1:${BACKEND_PORT}`,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${BACKEND_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'e2e',
  SUPABASE_SERVICE_ROLE_KEY: 'e2e',
  CRON_SECRET: 'e2e',
  GEMINI_API_KEY: '',
  GROQ_API_KEY: '',
  ANTHROPIC_API_KEY: '',
  XAI_API_KEY: '',
};
