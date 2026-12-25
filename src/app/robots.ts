import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/outreach/agent-guide'],
      disallow: ['/api/', '/dashboard', '/settings', '/onboarding', '/zero-day', '/outreach'],
    },
    sitemap: SITE_URL + '/sitemap.xml',
  };
}
