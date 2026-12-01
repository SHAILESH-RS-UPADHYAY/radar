import { describe, expect, it } from 'vitest';
import { ALERT_SOURCES, parseAlertEmail } from './alert-email';
import { applyLane } from '@/lib/apply/lane';

const job = (p: 'iimjobs_email' | 'shine_email', href: string) => ALERT_SOURCES[p].job(new URL(href));

describe('iimjobs and Shine alert links', () => {
  it('reads the job id from each site, tracking dropped', () => {
    expect(
      job('iimjobs_email', 'https://m.iimjobs.com/j/product-manager-fintech-1749116?ref=mail&utm_source=x'),
    ).toEqual({
      id: 'iimjobs:1749116',
      url: 'https://www.iimjobs.com/j/product-manager-fintech-1749116',
    });
    expect(job('shine_email', 'https://www.shine.com/jobs/backend-developer/acme-tech/17712345/?from=alert')).toEqual({
      id: 'shine:17712345',
      url: 'https://www.shine.com/jobs/backend-developer/acme-tech/17712345',
      company: 'Acme Tech',
    });
    expect(job('iimjobs_email', 'https://www.iimjobs.com/c/it-systems-jobs')).toBeNull();
    expect(job('shine_email', 'https://www.shine.com/job-search/developer-jobs')).toBeNull();
  });

  it('turns a card in the mail into a job that you apply to on the board', () => {
    const html = `<a href="https://www.iimjobs.com/j/senior-backend-engineer-payments-1749120">Senior Backend Engineer - Payments</a>
      <div>Razorpay</div><div>Bangalore</div><div>5 - 9 yrs</div>`;
    const [j] = parseAlertEmail('iimjobs_email', { html, text: '', date: '2026-12-01T00:30:00.000Z' });
    expect(j.external_id).toBe('iimjobs:1749120');
    expect(j.title).toContain('Backend Engineer');
    expect(applyLane({ apply_url: j.apply_url })).toEqual({ lane: 'you', via: 'BOARD' });
  });
});
